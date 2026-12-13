// Node checks for the first fall's stepped fade (the DEFAULT first fall since 2026-12-08; was the opt-in trial): the long
// timing, the twelve NES-style steps (crystal-stepfade.js), and that the OLD first fall is untouched behind its hatch
// ({ style: "off" } -> trial null).
//   node scripts/sealing-crystal/crystal-stepfade.test.mjs          (run from modules/fabula-ultima-companion)
//   node scripts/sealing-crystal/crystal-stepfade.test.mjs --perf   + the post-pass cost per frame
import { fallState, fallEnd, fallBeats, fallSfx, firstFallTrial, FALL_SFX, BEATS, SHOW, COMBO, STEP_POP_S } from "./nidhogg-fall.js";
import { makeCrystalPainter, FRAME, LOOK } from "./crystal-painter.js";
import { makeCrystal, crystalMesh } from "./crystal-render.js";
import { makeFallPainter, VOID_FRAME } from "./fall-painter.js";
import { stepFade, stepFadeOn, STEP_FADE } from "./crystal-stepfade.js";

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const fnv = (s, h = 2166136261) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
const fnvU32 = (u, h = 2166136261) => { for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
const LUMA = { style: "luma" }, EDGES = { style: "edges" }, OFF = { style: "off" };
const OLD = firstFallTrial(OFF);   // null: the old first fall (the hatch)
// v4: 12 steps; the six v3 times (word 17.891 + 0.528 / 2.31 / 4.377 / 6.525 / 8.295 / 10.42) kept, the rest on beats / half-beats between
const STEPS = [18.419, 19.302, 20.201, 21.188, 22.268, 22.976, 23.609, 24.416, 25.310, 26.186, 27.295, 28.311];
const NS = STEPS.length, V3 = [18.419, 20.201, 22.268, 24.416, 26.186, 28.311];

// ── the switch: the stepped (luma) first fall unless the hatch is asked for ──
{
  delete globalThis.__fuFirstFallTrial;
  ok(firstFallTrial()?.style === "luma", "default (no global): the stepped first fall, luma");
  ok([{}, { style: "nes" }, true, "luma", 0].every((v) => firstFallTrial(v)?.style === "luma"), "anything unrecognised reads as the default (luma)");
  ok(firstFallTrial(LUMA)?.style === "luma" && firstFallTrial(EDGES)?.style === "edges", "luma / edges are honoured");
  ok(firstFallTrial(OFF) === null && firstFallTrial(null) === null, "{ style: off } (and null, the value on the wire) = the OLD first fall");
  globalThis.__fuFirstFallTrial = { style: "edges" };
  ok(firstFallTrial()?.style === "edges", "the global switch is read (edges)");
  globalThis.__fuFirstFallTrial = { style: "off" };
  ok(firstFallTrial() === null, "the global hatch is read (off)");
  delete globalThis.__fuFirstFallTrial;
  ok(near(fallEnd("first"), 30.488) && near(fallEnd("first", LUMA), 30.488) && fallEnd("first", null) === 20.6 && fallEnd("repeat") === 5.8 && fallEnd("repeat", LUMA) === 5.8 && fallEnd("repeat", null) === 5.8, "lengths: first 30.488 by default, 20.6 behind the hatch, the later fall 5.8 either way");
  ok(fallBeats("first") === BEATS.firstLong && fallSfx("first") === FALL_SFX.firstLong && fallBeats("first", null) === BEATS.first && fallSfx("first", null) === FALL_SFX.first, "default: the long beats and sounds; hatch: the old ones");
  ok(fallBeats("repeat") === BEATS.repeat && fallSfx("repeat") === FALL_SFX.repeat && fallBeats("repeat", null) === BEATS.repeat, "the later fall's beats / sounds whatever the variant");
  ok(fallState("first", 19).crystal?.stepFade?.style === "luma" && fallState("first", 19).trial === "luma", "fallState with no variant = the stepped luma show");
}

// ── the v4 step table: 12 steps, the six v3 times kept, one step every ~0.9 s, no gap over ~1.1 s ──
{
  const gaps = STEPS.slice(1).map((t, i) => t - STEPS[i]);
  ok(NS === 12 && COMBO.firstLong.steps.join() === STEPS.join() && STEP_FADE.steps === NS, `12 steps, the stepfade's count matches the plan (${STEP_FADE.steps})`);
  ok(V3.every((t) => STEPS.includes(t)), "the six v3 step times (bars / beats of the choir) are kept");
  ok(Math.max(...gaps) <= 1.12 && Math.min(...gaps) >= 0.6, `gaps ${gaps.map((g) => g.toFixed(2)).join(" / ")} s (0.6 .. 1.12)`);
  ok(STEP_FADE.LUMA_SHIFT.length === NS + 2 && STEP_FADE.LUMA_CUT.length === NS + 2 && STEP_FADE.TINT.length === NS + 1, "the luma / tint tables cover every step (+ the last pop)");
  ok(STEP_FADE.LUMA_SHIFT[NS] === 0 && STEP_FADE.LUMA_CUT[NS] === 0 && STEP_FADE.TINT[NS] === 0 && STEP_FADE.LUMA_SHIFT[NS + 1] < 0, "the last step is the full picture, its pop one level brighter");
  ok(STEP_FADE.LUMA_SHIFT.slice(1, NS + 1).every((v, i, A) => i === 0 || v < A[i - 1]) && STEP_FADE.LUMA_CUT.slice(1, NS + 1).every((v, i, A) => i === 0 || v <= A[i - 1]), "each step dims less and draws at least as much as the last");
}

// ── the OLD first fall (hatch) and the later fall are unchanged (hashes taken at HEAD before the trial was added) ──
{
  const rows = [];
  for (let i = 0; i <= 2200; i++) { const T = i * 0.01; rows.push(JSON.stringify(fallState("first", T, OLD))); rows.push(JSON.stringify(fallState("repeat", T))); }
  rows.push(JSON.stringify({ e1: fallEnd("first", OLD), e2: fallEnd("repeat"), sfx: [fallSfx("first", OLD), fallSfx("repeat")], beats: [fallBeats("first", OLD), fallBeats("repeat")], show: [SHOW.first, SHOW.repeat], combo: COMBO.first }));
  const h = fnv(rows.join("|")).toString(16);
  ok(h === "485a7c9e", `the old first fall (hatch) + the later fall: state, sounds, beats and tables unchanged (hash ${h})`);
  let same = 0;
  for (let i = 0; i <= 700; i++) { const T = i * 0.01, r = JSON.stringify(fallState("repeat", T)); if (r === JSON.stringify(fallState("repeat", T, null)) && r === JSON.stringify(fallState("repeat", T, LUMA)) && r === JSON.stringify(fallState("repeat", T, EDGES))) same++; }
  ok(same === 701, `the later fall's state is the same whatever the first-fall variant (${same}/701)`);
  ok([13.3, 15, 20].every((T) => !("stepFade" in fallState("first", T, OLD).crystal) && !("trial" in fallState("first", T, OLD))), "hatch: no stepped fields in the state");
  const P = makeCrystalPainter();
  let hc = 2166136261;
  for (const T of [13.2, 13.5, 14.0, 14.6, 16, 17.3, 17.5, 18, 20]) {
    const c = fallState("first", T, OLD).crystal;
    const o = P.draw({ t: Math.floor(T * 60) / 60, st: { stage: 0, stageT: -1e9, hitT: null, deathT: null, floorClip: false, reveal: c.reveal, opaque: c.opaque, sweep: c.sweep, flameK: c.flameK } });
    hc = fnvU32(new Uint32Array(o.color), hc); hc = fnvU32(new Uint32Array(o.light), hc);
  }
  for (const [t, st] of [[3, { stage: 2, stageT: -1e9 }], [5.5, { stage: 3, stageT: 5 }], [100.5, { stage: 3, stageT: 50, deathT: 100, floorClip: false }], [108, { stage: 3, stageT: 50, deathT: 100, floorClip: false }], [10.05, { stage: 1, stageT: -1e9, hitT: 10, hitSide: 1 }]]) {
    const o = P.draw({ t, st: { hitT: null, deathT: null, ...st } });
    hc = fnvU32(new Uint32Array(o.color), hc); hc = fnvU32(new Uint32Array(o.light), hc);
  }
  ok(hc.toString(16) === "959bd6dd", `the crystal's frames (first fall, idle, cracks, death, hit) are pixel-identical (hash ${hc.toString(16)})`);
  // the void layer as the show asks for it behind the hatch (trial: this.trial?.style ?? null -> null), and "off"
  for (const tv of [null, "off"]) {
    const vp = makeFallPainter({ layer: "void", kind: "first", trial: tv, ...VOID_FRAME });
    let hv = 2166136261;
    for (const T of [10.45, 11, 12.9, 13.3, 14, 17.8, 19]) { const o = vp.draw({ T }); hv = fnvU32(new Uint32Array(o.color), hv); hv = fnvU32(new Uint32Array(o.light), hv); }
    ok(hv.toString(16) === "3b8bc959", `hatch (void trial ${tv}): the void layer's frames are pixel-identical (hash ${hv.toString(16)})`);
  }
}

// ── the default first fall = the stepped luma show, through every path the show uses ──
{
  const rows = (tr) => { const r = []; for (let i = 0; i <= 3200; i += 7) r.push(JSON.stringify(tr === undefined ? fallState("first", i * 0.01) : fallState("first", i * 0.01, tr))); return r.join("|"); };
  ok(rows(undefined) === rows(LUMA) && rows(undefined) === rows(firstFallTrial()), "fallState('first', T) with no variant == { style: luma } == firstFallTrial() with no global");
  // the show's void layer passes the style string (or null); absent = the default long plan
  const vd = makeFallPainter({ layer: "void", kind: "first", ...VOID_FRAME }), vl = makeFallPainter({ layer: "void", kind: "first", trial: "luma", ...VOID_FRAME });
  const hsh = (p) => { let h = 2166136261; for (const T of [10.45, 13, 15, 19, 23, 28.5]) { const o = p.draw({ T }); h = fnvU32(new Uint32Array(o.color), h); h = fnvU32(new Uint32Array(o.light), h); } return h; };
  ok(hsh(vd) === hsh(vl), "void layer: no trial given == trial 'luma' (the long plan)");
}

// ── the long first fall's timing (the default, both styles) ──
for (const trial of [LUMA, EDGES]) {
  const at = (T) => fallState("first", T, trial), tag = trial.style;
  ok(near(fallEnd("first", trial), 30.488) && fallBeats("first", trial).end === 30.488 && fallBeats("first", trial).crystal === 18.419 && near(fallBeats("first", trial).soul, 29.15), `${tag}: 30.488 s, crystal beat 18.419, soul 29.15`);
  ok(at(7.3).smoke && at(7.4).arenaBlack && !at(7.4).smoke, `${tag}: black at 7.4 (unchanged)`);
  ok(at(10.39).void === null && at(10.4).void, `${tag}: first heartbeat at 10.4`);
  ok(fallSfx("first", trial).filter((c) => c.file === "Soundboard/Blind.ogg").map((c) => c.beat).join() === "10.4,12.9,14.4", `${tag}: heartbeats 10.4 / 12.9 / 14.4`);
  let camMax = 0; for (let T = 0; T <= 31; T += 0.05) camMax = Math.max(camMax, at(T).cam);
  ok(camMax === 0, `${tag}: no camera move at all`);
  ok(at(7.5).party === 0 && at(9.39).party === 0 && at(9.9) .party > 0 && at(9.9).party < 1 && near(at(10.4).party, 1) && at(13).party === 1, `${tag}: party + summons back 9.4 -> 10.4`);
  ok(at(0.6).hud === 0 && at(29.68).hud === 0 && at(30.1).hud > 0 && near(at(30.488).hud, 1), `${tag}: HUD back over the last 0.8 s (29.688 -> 30.488)`);
  ok(at(18.418).crystal === null && at(18.419).crystal?.stepFade?.step === 1, `${tag}: nothing of the crystal before 18.419, step 1 at 18.419`);
  ok(STEPS.every((s, i) => at(s).crystal.stepFade.step === i + 1 && (i === 0 || at(s - 0.001).crystal.stepFade.step === i)), `${tag}: steps at ${STEPS.join(" / ")}`);
  ok(at(28.311).crystal.stepFade.step === NS && at(28.31).crystal.stepFade.step === NS - 1 && at(32).crystal.stepFade.step === NS, `${tag}: whole from 28.311`);
  ok(at(28.69).crystal.sweep === null && at(28.8).crystal.sweep && at(29.16).crystal.sweep === null, `${tag}: the flash 28.7 -> 29.15`);
  ok(at(28.6).crystal.opaque === 1 && at(29.16).crystal.opaque === 0, `${tag}: solid until the flash has passed, clear after`);
  ok(near(fallSfx("first", trial).find((c) => c.file === "Soundboard/Wind1.ogg").beat, 28.85) && near(fallSfx("first", trial).find((c) => c.file === "Soundboard/Fire1.ogg").beat, 29.2), `${tag}: the flash's sounds follow it (Wind1 28.85, Fire1 29.2)`);
  ok(!at(30.48).done && at(30.488).done, `${tag}: done at 30.488`);
  ok(at(19).trial === tag && at(19).crystal.stepFade.style === tag, `${tag}: the style rides the state`);
  // exactly 12 levels, no ramp: every 60 Hz frame from step 1 on is a step (alpha 1, reveal 1), its pop only in its first 2 frames
  const seen = new Set(); let bad = 0, pops = 0;
  for (let f = 0; f <= 60 * 14; f++) {
    const T = STEPS[0] + f / 60, c = at(T).crystal, sf = c.stepFade;
    if (c.alpha !== 1 || c.reveal !== 1 || !Number.isInteger(sf.step) || sf.step < 1 || sf.step > NS || (sf.pop !== 0 && sf.pop !== 1)) bad++;
    const since = T - STEPS[sf.step - 1];
    if (sf.pop) { pops++; if (since >= 2 / 60) bad++; } else if (since < 2 / 60 - 1e-6) bad++;
    seen.add(sf.step);
  }
  ok(seen.size === NS && bad === 0, `${tag}: exactly ${NS} levels, nothing between them (bad frames ${bad})`);
  ok(pops >= NS && pops <= 2 * NS, `${tag}: a pop of ~2 frames on each step (${pops} pop frames over ${NS} steps)`);
  ok(near(STEP_POP_S, 2 / 60, 1e-5), "pop = 2 frames");
  // the heartbeats' light steps out with the crystal (the void layer's long plan)
  const vp = makeFallPainter({ layer: "void", kind: "first", trial: tag, ...VOID_FRAME }), vn = makeFallPainter({ layer: "void", kind: "first", trial: null, ...VOID_FRAME });
  const sum = (o) => { const u = new Uint32Array(o.color); let s = 0; for (const v of u) s += v >>> 24; return s; };
  ok(sum(vp.draw({ T: 15 })) > 0 && sum(vp.draw({ T: STEPS[0] - 0.1 })) === 0 && sum(vp.draw({ T: STEPS[0] + 0.1 })) === 0 && sum(vp.draw({ T: 23 })) === 0 && sum(vn.draw({ T: 15 })) === 0, `${tag}: each blink is out by 0.95 s after its beat (nothing stands between blinks or over the crystal) (no stray halo over the crystal; the normal fall's is out by 14.6)`);
}

// ── the picture: twelve different levels, the last one IS the normal crystal ──
const P = makeCrystalPainter();
const stOf = (c) => ({ stage: 0, stageT: -1e9, hitT: null, deathT: null, floorClip: false, reveal: c.reveal, opaque: c.opaque, sweep: c.sweep, flameK: c.flameK, ...(c.stepFade ? { stepFade: { ...c.stepFade } } : {}) });
const frame = (T, trial, t = 3) => { const o = P.draw({ t, st: stOf(fallState("first", T, trial).crystal) }); return { C: new Uint32Array(o.color).slice(), L: new Uint32Array(o.light).slice() }; };
const visible = ({ C, L }) => { let n = 0; for (let i = 0; i < C.length; i++) if (C[i] >>> 24 || (L[i] & 0xffffff)) n++; return n; };
const same = (a, b) => a.C.every((v, i) => v === b.C[i]) && a.L.every((v, i) => v === b.L[i]);
{
  const ref = frame(15, null);   // the normal first fall, fully in, before its flash
  for (const trial of [LUMA, EDGES]) {
    const tag = trial.style, F = STEPS.map((s) => frame(s + 0.1, trial)), n = F.map(visible), hs = F.map((f) => fnvU32(f.C, fnvU32(f.L)));
    ok(n[0] > 200, `${tag}: step 1 shows something (${n[0]} px)`);
    ok(new Set(hs).size === NS, `${tag}: the ${NS} steps all differ`);
    ok(n.every((v, i) => i === 0 || v >= n[i - 1]), `${tag}: every step shows at least as much as the last (${n.join(" / ")})`);
    ok(same(F[NS - 1], ref), `${tag}: step ${NS} is the normal crystal, pixel for pixel`);
    ok(!same(frame(STEPS[2] + 0.001, trial), F[2]) && same(frame(STEPS[2] + 0.05, trial), F[2]), `${tag}: the pop differs, then it settles`);
  }
  // luma: the brightest come first, the darkest last; edges: the silhouette alone first
  const l1 = frame(18.5, LUMA), e1 = frame(18.5, EDGES);
  const mean = (C) => { let s = 0, k = 0; for (const v of C) if (v >>> 24) { s += (77 * (v & 255) + 150 * ((v >>> 8) & 255) + 29 * ((v >>> 16) & 255)) >> 8; k++; } return k ? s / k : 0; };
  ok(visible(e1) < visible(l1) && visible(e1) > 200 && mean(e1.C) > 25, `edges: step 1 is a thin visible outline (${visible(e1)} px, mean luma ${mean(e1.C).toFixed(0)})`);
  // luma v4 (the user: "the jump from nothing to first step is too far ... each step faster"): step 1's brightest pixels
  // near 20% (v3 ~40%, the invisible v2 ~11%; the game reads ~1.3x brighter), still the crown's shape (>3000 px, mean
  // above the ghost's 15.5), then an even climb: each step's p99 brighter than the last by 10-30 (no two alike, no big
  // jump), peaks never falling (colour + light over black, 8-bit luma)
  const lumaOf = ({ C, L }) => { const ys = []; for (let i = 0; i < C.length; i++) { const c = C[i], l = L[i]; const r = Math.min(255, (c & 255) + (l & 255)), g = Math.min(255, ((c >>> 8) & 255) + ((l >>> 8) & 255)), b = Math.min(255, ((c >>> 16) & 255) + ((l >>> 16) & 255)); const y = (77 * r + 150 * g + 29 * b) >> 8; if (y > 2) ys.push(y); } ys.sort((a, b) => a - b); return { n: ys.length, peak: ys.at(-1) ?? 0, p99: ys[Math.floor(ys.length * 0.99)] ?? 0, mean: ys.reduce((a, b) => a + b, 0) / (ys.length || 1) }; };
  const LS = STEPS.map((s) => lumaOf(frame(s + 0.1, LUMA)));
  ok(LS[0].peak >= 40 && LS[0].peak <= 60 && LS[0].mean >= 22 && LS[0].n > 3000, `luma: step 1 gentle but there (peak ${LS[0].peak}, mean ${LS[0].mean.toFixed(1)}, ${LS[0].n} px)`);
  const d99 = LS.slice(1).map((v, i) => v.p99 - LS[i].p99);
  ok(LS.every((v, i) => i === 0 || v.peak >= LS[i - 1].peak) && d99.every((d) => d >= 10 && d <= 30), `luma: an even climb (p99 ${LS.map((v) => v.p99).join(" / ")}; peaks ${LS.map((v) => v.peak).join(" / ")})`);
}
// ── the pass itself ──
{
  ok(!stepFadeOn(null) && !stepFadeOn({ step: NS, pop: 0 }) && stepFadeOn({ step: NS, pop: 1 }) && stepFadeOn({ step: 6, pop: 0 }) && stepFadeOn({ step: 1, pop: 0 }), "the pass runs only while a step is not the whole picture");
  const C = new Uint32Array([0xff000000 | (212 << 16) | (226 << 8) | 255 /* K(7) */, 0xff120312 /* near-black */, 0]), L = new Uint32Array(3);
  stepFade(C, L, 3, 1, [0, 0, 2, 0], { step: 1, pop: 0, style: "luma" });
  ok(C[0] !== 0 && C[1] === 0 && C[2] === 0, "luma step 1: a bright pixel stays (dimmed), a dark one is not drawn");
  ok(STEP_FADE.TINT.slice(9).every((t) => t === 0) && STEP_FADE.TINT.slice(1, 9).every((t, i, A) => t > 0 && (i === 0 || t < A[i - 1])), "steps 1-8 tinted (easing out), 9-12 true colour");
}

if (process.argv.includes("--perf")) {
  // the post-pass alone, over the real 608 x 548 frame's drawn box (crystal-render's raw output, as the painter hands
  // it over, edge mask included), every step and pop, both styles; a fresh copy of the frame for each timing
  const W = FRAME.W, H = FRAME.H, cr = makeCrystal(W, H), mesh = crystalMesh(LOOK.seed), mask = new Uint8Array(W * H);
  const raw = (t, edges) => {
    mask.fill(0);
    const f = cr.draw(t, { cx: FRAME.CX, floorY: FRAME.FLOOR, ...LOOK, mesh, stage: 0, stageT: -1e9, hitT: null, deathT: null, floorClip: false, reveal: 1, opaque: 1, flameK: 1, ...(edges ? { edgeMask: mask } : {}) });
    return { C: f.color.slice(), L: f.light.slice(), box: cr.box() };
  };
  for (const style of ["luma", "edges"]) {
    const ms = [];
    for (let k = 0; k < 300; k++) {
      const step = 1 + (k % STEP_FADE.steps), pop = (k >> 3) & 1, r = raw(1 + k / 60, style === "edges");
      const t0 = performance.now();
      stepFade(r.C, r.L, W, H, r.box, { step, pop, style }, style === "edges" ? mask : null);
      if (k >= 30) ms.push(performance.now() - t0);
    }
    ms.sort((x, y) => x - y);
    const avg = ms.reduce((x, y) => x + y, 0) / ms.length;
    console.log(`perf ${style}: post-pass avg ${avg.toFixed(3)} ms, p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(3)} ms, worst ${ms.at(-1).toFixed(3)} ms per frame`);
  }
  // the whole painter (paint + pass + premultiply), the trial against no pass, same poses
  const P2 = makeCrystalPainter();
  for (const [label, sf] of [["no pass (normal)", null], ["luma step 3", { step: 3, pop: 0, style: "luma" }], ["edges step 3", { step: 3, pop: 0, style: "edges" }], ["no pass (normal) again", null]]) {
    const ms = [];
    for (let k = 0; k < 200; k++) {
      const o = P2.draw({ t: 2 + k / 60, st: { stage: 0, stageT: -1e9, hitT: null, deathT: null, floorClip: false, reveal: 1, opaque: 1, flameK: 1, ...(sf ? { stepFade: sf } : {}) } });
      if (k >= 40) ms.push(o.ms);
    }
    console.log(`perf painter ${label}: avg ${(ms.reduce((x, y) => x + y, 0) / ms.length).toFixed(2)} ms/frame`);
  }
}

console.log(`${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
