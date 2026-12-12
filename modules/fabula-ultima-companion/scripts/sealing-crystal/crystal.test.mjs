// Sealing Crystal — Node checks for the ported painter (no Foundry, no DOM).
//   node scripts/sealing-crystal/crystal.test.mjs           checks
//   node scripts/sealing-crystal/crystal.test.mjs --perf    + paint cost per stage
import { makeCrystalPainter, FRAME, premultiply } from "./crystal-painter.js";
import { DEATH, ENDING, ENDING_BLACK_AT, endingScreen } from "./crystal-death.js";

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log("FAIL", msg); } };

// crackStage (leaf): what the host draws AND what Nidhogg's kit reads (BOSS_STAGE) — 75 / 50 / 25 %.
const { crackStage } = await import("./crack-stage.js");
ok([[100, 100, 0], [76, 100, 0], [75, 100, 1], [51, 100, 1], [50, 100, 2], [26, 100, 2], [25, 100, 3], [0, 100, 3]].every(([h, m, s]) => crackStage(h, m) === s), "crackStage reads 75 / 50 / 25 %");
ok(crackStage(5, 0) === 0 && crackStage("x", 100) === 0, "crackStage: no max / no HP reads intact");
const runtimeSrc = await import("node:fs").then((fs) => fs.readFileSync(new URL("./crystal-runtime.js", import.meta.url), "utf8"));
ok(/from "\.\/crack-stage\.js"/.test(runtimeSrc) && !/r <= 0\.25/.test(runtimeSrc), "the runtime draws from the shared crackStage, no copy of its own");
// fix pass C: the stage floor is only the Oath's (no in-memory "shown" term), and crackFloorOf is cached per state change
ok(/Math\.max\(crackStage\(hp, max\), this\.#floor\(\)\)/.test(runtimeSrc) && !/this\.stage \?\? 0/.test(runtimeSrc), "crystal stage = max(raw, the Oath's floor) only");
ok((runtimeSrc.match(/crackFloorOf\(/g) ?? []).length === 1 && /floorAt !== _floorEpoch/.test(runtimeSrc) && /Hooks\.on\("updateActiveEffect", bumpFloor\)/.test(runtimeSrc), "crackFloorOf read once per state change (epoch cache), not per frame");

const P = makeCrystalPainter();
const n = FRAME.W * FRAME.H;
function paint(t, st) {
  const out = P.draw({ t, st });
  return { C: new Uint32Array(out.color), L: new Uint32Array(out.light), ms: out.ms };
}
function extent(C, L) {
  let x0 = FRAME.W, y0 = FRAME.H, x1 = -1, y1 = -1, opaque = 0;
  for (let y = 0; y < FRAME.H; y++) for (let x = 0; x < FRAME.W; x++) {
    const i = y * FRAME.W + x, a = C[i] >>> 24;
    if (a === 255) opaque++;
    if (a || (L[i] & 0xffffff)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { x0, y0, x1, y1, opaque };
}
const lightSum = (L) => { let s = 0; for (let i = 0; i < n; i++) s += (L[i] & 255) + ((L[i] >>> 8) & 255) + ((L[i] >>> 16) & 255); return s; };

// 1. every stage paints a crystal standing on the feet, inside the frame, never touching its edge
const base = { stageT: -1e9, hitT: null, deathT: null };
const light = [];
for (let stage = 0; stage <= 3; stage++) {
  let box = null, L0 = 0;
  for (let k = 0; k < 24; k++) {
    const { C, L } = paint(k * 0.5, { ...base, stage });
    const e = extent(C, L);
    box = box ? { x0: Math.min(box.x0, e.x0), y0: Math.min(box.y0, e.y0), x1: Math.max(box.x1, e.x1), y1: Math.max(box.y1, e.y1), opaque: Math.min(box.opaque, e.opaque) } : e;
    L0 += lightSum(L);
  }
  light.push(L0);
  ok(box.opaque > 15000, `stage ${stage}: a solid crystal is painted (min opaque px ${box.opaque})`);
  ok(box.x0 > 2 && box.y0 > 2 && box.x1 < FRAME.W - 3 && box.y1 < FRAME.H - 3, `stage ${stage}: inside the frame with a margin over a full turn (${JSON.stringify(box)})`);
  ok(box.y1 > FRAME.FLOOR, `stage ${stage}: its floor light reaches below the feet (y1 ${box.y1} > ${FRAME.FLOOR})`);
}
// 2. the cracks' beams: more light at every stage
for (let s = 1; s <= 3; s++) ok(light[s] > light[s - 1] * 1.1, `stage ${s} gives off more light than stage ${s - 1} (${light[s]} vs ${light[s - 1]})`);

// 3. it turns: two moments a quarter turn apart differ
{
  const a = paint(0, { ...base, stage: 1 }).C, b = paint(3, { ...base, stage: 1 }).C;
  let d = 0; for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  ok(d > 5000, `it turns (px changed over 3 s: ${d})`);
}
// 4. a hit flashes it white for a moment, then debris flies
{
  const flash = paint(10.01, { ...base, stage: 1, hitT: 10, hitSide: 1 }).C;
  let white = 0; for (let i = 0; i < n; i++) if (flash[i] === 0xffffffff) white++;
  ok(white > 10000, `a hit flashes it white (${white} white px)`);
  const later = extent(...Object.values(paint(10.4, { ...base, stage: 1, hitT: 10, hitSide: 1 })).slice(0, 2));
  ok(later.opaque > 15000, "after the flash the crystal is back");
}
// 5. a new stage reveals its cracks and its beams burst out (light rises over the first 0.2 s)
{
  const at = (dt) => lightSum(paint(20 + dt, { ...base, stage: 2, stageT: 20 }).L);
  ok(at(0.2) > at(0.02) * 1.05, `the new stage's beams burst out (${at(0.02)} -> ${at(0.2)})`);
}
// 6. the death plays end to end without throwing, and the frames stay in the frame buffer
{
  let threw = null;
  try { for (let D = 0; D < DEATH.end; D += 0.37) paint(100 + D, { ...base, stage: 3, stageT: 50, deathT: 100, floorClip: false }); }
  catch (e) { threw = e; }
  ok(!threw, `the death paints from 0 to ${DEATH.end} s${threw ? ": " + threw.stack : ""}`);
}
// 7. the buffers handed back are reused (no new allocation)
{
  const o1 = P.draw({ t: 1, st: { ...base, stage: 0 } });
  const o2 = P.draw({ t: 1.1, st: { ...base, stage: 0 }, color: o1.color, light: o1.light });
  ok(o2.color === o1.color && o2.light === o1.light, "handed-back buffers are painted into");
  const o3 = P.draw({ t: 1.2, st: { ...base, stage: 0 }, color: new ArrayBuffer(16), light: null });
  ok(o3.color.byteLength === n * 4 && o3.light.byteLength === n * 4, "a wrong-size buffer is replaced");
}

// 8. the hand-off is premultiplied, and its box holds every non-empty pixel and nothing beyond
{
  const src = new Uint32Array(5 * 4), dst = new Uint32Array(20).fill(7);
  src[1 * 5 + 1] = ((128 << 24) | (0 << 16) | (100 << 8) | 255) >>> 0;   // r 255, g 100, a 128
  src[2 * 5 + 3] = 0xff112233;
  src[3 * 5 + 0] = 0x00ffffff;                                            // alpha 0: empty
  const r = premultiply(src, dst, 5, 4);
  ok(JSON.stringify(r) === "[1,1,3,2]", `box of the non-empty pixels (${JSON.stringify(r)})`);
  const v = dst[6];
  ok((v & 255) === 128 && ((v >>> 8) & 255) === 50 && (v >>> 24) === 128, `rgb x alpha (${(v & 255)}, ${(v >>> 8) & 255}, a ${v >>> 24})`);
  ok(dst[13] === 0xff112233 && dst[15] === 0 && dst[0] === 0, "opaque copied as is, empty and alpha-0 cleared");
  ok(premultiply(new Uint32Array(4), new Uint32Array(4), 2, 2) === null, "an empty frame has no box");
  // a painted frame: the box matches a scan of the result
  const out = P.draw({ t: 3, st: { ...base, stage: 2 } }), C = new Uint32Array(out.color);
  let x0 = FRAME.W, y0 = FRAME.H, x1 = -1, y1 = -1;
  for (let y = 0; y < FRAME.H; y++) for (let x = 0; x < FRAME.W; x++) if (C[y * FRAME.W + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  ok(JSON.stringify(out.cRect) === JSON.stringify([x0, y0, x1, y1]), `painted colour box ${JSON.stringify(out.cRect)} = scan ${JSON.stringify([x0, y0, x1, y1])}`);
  const area = (q) => (q[2] - q[0] + 1) * (q[3] - q[1] + 1);
  console.log(`  stage 2 boxes: colour ${(100 * area(out.cRect) / n).toFixed(0)}% / light ${(100 * area(out.lRect) / n).toFixed(0)}% of the frame`);
}

// 9. the director's removal waits for the show: the white clearing (not the last foe) or, as the battle's last foe,
//    the black (defeat style crystal_death covers the longer, ENDING_BLACK_AT)
{
  const { DEFEAT_STYLES } = await import("../battle-director/defeat-styles.js");
  const d = DEFEAT_STYLES.crystal_death;
  ok(d?.external === "crystal-death" && d.internal, "defeat style crystal_death is external, played by the crystal runtime");
  ok(ENDING_BLACK_AT > DEATH.whiteGone, `the ending's black (${ENDING_BLACK_AT} s) comes after the white would have cleared (${DEATH.whiteGone} s)`);
  ok(d?.totalMs >= ENDING_BLACK_AT * 1000 && d.totalMs <= ENDING_BLACK_AT * 1000 + 1000, `its totalMs (${d?.totalMs}) covers the ending's black (${ENDING_BLACK_AT * 1000})`);
  ok(d.startOnHit === true && d.stopsBgm === true && d.battleEnd?.quiet === true, "it starts on the killing blow, stops the music there, and asks for the quiet battle end");
}

// 10. the ending (the user, 2026-11-11): full white held ~5 s, then black, held
{
  const at = (D) => endingScreen(D);
  ok(at(DEATH.whiteFull - 0.1).white === null && at(DEATH.whiteFull - 0.1).black === 0, "before full white: the death's own white, no black");
  ok(at(DEATH.whiteFull).white === 1 && at(DEATH.whiteGone + 1).white === 1, "from full white on the white is held (it does not clear)");
  ok(ENDING.holdWhite >= 4.5 && ENDING.holdWhite <= 5.5, `the white holds ~5 s (${ENDING.holdWhite})`);
  ok(at(DEATH.whiteFull + ENDING.holdWhite - 0.01).black === 0, "no black during the hold");
  const mid = at(DEATH.whiteFull + ENDING.holdWhite + ENDING.toBlack / 2).black;
  ok(mid > 0.3 && mid < 0.7, `half way through the fade it is half black (${mid.toFixed(2)})`);
  ok(at(ENDING_BLACK_AT).black === 1 && at(ENDING_BLACK_AT + 300).black === 1, "black from ENDING_BLACK_AT on, and it stays");
}

// 11. the killing blow as bullet time (tools/handoffs/crystal-death-bullet-time-design.md): the spin, the punch, the
//     afterimages, the flash and the vignette inside the first 2 s; every beat from 2 s on unchanged
{
  const { BLOW, deathSpin, deathTimeline, blowPunch, blowFlash, blowVignette, blowGhosts, BLOW_GHOSTS_END } = await import("./crystal-death.js");
  const turn = 12, w0 = (2 * Math.PI) / turn, hs = BLOW.hitStop, e = 1e-6;
  const vel = (D) => (deathSpin(D + e, turn) - deathSpin(D - e, turn)) / (2 * e);
  ok(deathSpin(0, turn) === 0 && Math.abs(deathSpin(1e-4, turn)) < 1e-9, "spin: continuous at D 0 (frozen in the hit-stop)");
  ok(deathSpin(hs, turn) === 0 && Math.abs(deathSpin(hs + 1e-5, turn)) < 1e-5, "spin: continuous at the hit-stop's end");
  ok(Math.abs(vel(hs + 1e-4) - w0) < 1e-3 * w0, `spin: slow motion starts at the spin's own speed (${vel(hs + 1e-4).toFixed(4)} vs ${w0.toFixed(4)})`);
  ok(Math.abs(vel(DEATH.spin - 1e-4)) < 1e-6, "spin: velocity 0 at D 2.0");
  ok(deathSpin(DEATH.spin, turn) === deathSpin(99, turn) && [2.5, 5, 10, 17, 28].every((D) => deathSpin(D, turn) === deathSpin(99, turn)), "spin: constant from D 2.0 on, = deathSpin(99) (the resting yaw)");
  let mono = true; for (let D = 0; D < 2.2; D += 0.01) if (deathSpin(D + 0.01, turn) < deathSpin(D, turn) - 1e-12) mono = false;
  ok(mono, "spin: never turns back");
  ok(Math.abs(deathSpin(99, turn) - (w0 * (DEATH.spin - hs)) / (BLOW.slowPow + 1)) < 1e-12, `spin: resting yaw ${deathSpin(99, turn).toFixed(4)} rad`);
  // the punch: 1.08 at 0.03, back to 1 by 0.9, continuous
  ok(blowPunch(0) === 1 && Math.abs(blowPunch(BLOW.punchIn) - BLOW.punch) < 1e-9 && blowPunch(BLOW.punchBack) === 1 && blowPunch(5) === 1, "punch: 1 -> 1.08 at 0.03 -> 1 by 0.9");
  let jump = 0; for (let D = 0; D < 1; D += 0.001) jump = Math.max(jump, Math.abs(blowPunch(D + 0.001) - blowPunch(D)));
  ok(jump < 0.01, `punch: continuous, no step (the punch-in 0.08 over 30 ms) (${jump.toFixed(4)} per ms)`);
  // the flash, the vignette
  ok(blowFlash(0) === BLOW.flash && blowFlash(BLOW.flashOut) === 0 && blowFlash(0.06) > 0.17 && blowFlash(0.06) < 0.18, "flash: 0.35 -> 0 by 0.12");
  ok(blowVignette(0) === 0 && blowVignette(0.4) === BLOW.vignette && blowVignette(1.2) === BLOW.vignette && blowVignette(2.0) === 0 && blowVignette(1.6) > 0.2 && blowVignette(1.6) < 0.25, "vignette: 0 -> 0.45 over 0.4, out across 1.2-2.0");
  // the afterimages: one per echo, at its time, all gone by 1.7
  const g = (D) => blowGhosts(D);
  ok(BLOW.echo.every((ec, i) => Math.abs(g(ec.dt)[i].a - BLOW.ghostAlpha[i]) < 1e-9 && g(ec.dt - 0.001)[i].a === 0 && g(ec.dt)[i].s === 1), "ghosts: each starts at its echo's time, at its alpha, at scale 1");
  ok(BLOW.echo.every((ec, i) => Math.abs(g(ec.dt + BLOW.ghostLife - 1e-6)[i].s - 1.1) < 1e-3), "ghosts: grow to 1.10 over 0.35 s");
  ok(BLOW_GHOSTS_END <= 1.7 && g(1.7).every((q) => q.a === 0) && g(BLOW_GHOSTS_END + 1e-9).every((q) => q.a === 0), `ghosts: all gone by 1.7 (${BLOW_GHOSTS_END.toFixed(2)})`);
  // snapshot: every beat from 2.0 s on, hashed (the HEAD before the bullet time hashed 958180b4)
  const rows = [JSON.stringify(DEATH)];
  for (let i = 0; i <= 2800; i++) { const t = deathTimeline(2 + i * 0.01); rows.push(Object.entries(t).map(([k, v]) => k + "=" + (typeof v === "number" ? v.toFixed(6) : v)).join(",")); }
  let h = 2166136261; for (const ch of rows.join("|")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  ok(h.toString(16) === "958180b4", `the death's beats from 2.0 s on are unchanged (hash ${h.toString(16)})`);
  // the show: a pure function of D, nothing global slowed
  const showSrc = await import("node:fs").then((fs) => fs.readFileSync(new URL("./crystal-death-show.js", import.meta.url), "utf8"));
  ok(!/ticker\.(speed|maxFPS)\s*=/.test(showSrc), "the show never sets the ticker's speed or maxFPS");
  ok(/g\.destroy\(\{ children: false, texture: false, baseTexture: false \}\)/.test(showSrc), "finish() destroys the afterimage sprites without their shared texture");
}


// 12. the particle flame trial (P4 of tools/handoffs/particle-flame-port-plan.md): st.soulFlame === "particle" swaps the
//     idle painter's soul.draw for the particle flame; without the key the frame is what it always was
{
  const fnv = (h, u) => { for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
  const hashRun = (mk, seq, flag) => {
    const Q = mk(); let h = 2166136261;
    for (const [t, st] of seq) { const o = Q.draw({ t, st: flag ? { ...st, soulFlame: "particle" } : st }); h = fnv(fnv(h, new Uint32Array(o.color)), new Uint32Array(o.light)); }
    return { h: h.toString(16), Q };
  };
  // (a) off = the hash taken from the untouched painter before the change (stages 0 and 2, a hit on each side)
  const seqOff = [];
  for (const stage of [0, 2]) for (let k = 0; k < 6; k++) seqOff.push([10 + k * 0.5 + stage * 0.013, { ...base, stage }]);
  seqOff.push([20.05, { ...base, stage: 1, hitT: 20, hitSide: 1 }], [20.2, { ...base, stage: 1, hitT: 20, hitSide: -1 }]);
  const off = hashRun(() => makeCrystalPainter(), seqOff, false);
  ok(off.h === "9cbc23f3", `no soulFlame key: pixels identical to before the change (hash ${off.h})`);
  ok(off.Q.particleFlame() === null, "a painter that never gets the flag never builds the flame instance");
  const off2 = hashRun(() => makeCrystalPainter(), seqOff, false);
  ok(off2.h === "9cbc23f3", "off stays the same on a second fresh painter");
  // (b) on: a flame is drawn, only inside the crystal, and two fresh painters fed the same times agree
  const seqOn = []; for (let k = 0; k < 40; k++) seqOn.push([30 + k / 60, { ...base, stage: 1 }]);
  const A = makeCrystalPainter(), B = makeCrystalPainter();
  let last = null, offLast = null;
  for (const [t, st] of seqOn) {
    const a = A.draw({ t, st: { ...st, soulFlame: "particle" } }); last = { C: new Uint32Array(a.color), L: new Uint32Array(a.light) };
    const b = B.draw({ t, st }); offLast = { C: new Uint32Array(b.color), L: new Uint32Array(b.light) };
  }
  let diff = 0, outside = 0;
  for (let i = 0; i < n; i++) if (last.C[i] !== offLast.C[i]) { diff++; if ((offLast.C[i] >>> 24) !== 255) outside++; }
  ok(diff > 1500, `on: a different flame is drawn (${diff} colour px differ from the current one)`);
  ok(outside === 0, `on: colour changes only inside the crystal's opaque hull (${outside} outside)`);
  ok(A.particleFlame() && A.particleFlame().stats().particles > 200, "on: the flame instance exists and holds particles");
  const on1 = hashRun(() => makeCrystalPainter(), seqOn, true), on2 = hashRun(() => makeCrystalPainter(), seqOn, true);
  ok(on1.h === on2.h && on1.h !== hashRun(() => makeCrystalPainter(), seqOn, false).h, `on: deterministic for the same time sequence (hash ${on1.h}), and not the current look`);
  // the rects the painter reports hold every non-empty pixel (the BoxPainter was told about the flame's writes)
  { const o = A.draw({ t: 31, st: { ...base, stage: 1, soulFlame: "particle" } }), C = new Uint32Array(o.color), L = new Uint32Array(o.light), W = FRAME.W;
    const inRect = (r, i) => { const x = i % W, y = (i / W) | 0; return r && x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]; };
    let badC = 0, badL = 0; for (let i = 0; i < n; i++) { if (C[i] && !inRect(o.cRect, i)) badC++; if ((L[i] & 0xffffff) && !inRect(o.lRect, i)) badL++; }
    ok(badC === 0 && badL === 0, `the colour / light rects hold every non-empty pixel (${badC} / ${badL} outside)`); }
  // time going backwards and a long gap are not replayed
  { const Q = makeCrystalPainter(), st = { ...base, stage: 0, soulFlame: "particle" };
    Q.draw({ t: 50, st }); Q.draw({ t: 50.1, st }); const t1 = Q.particleFlame().stats().t, r1 = Q.particleFlame().stats().rebased;
    Q.draw({ t: 49, st }); ok(Q.particleFlame().stats().t === t1, "time going backwards: the flame does not step");
    Q.draw({ t: 49.1, st }); ok(Q.particleFlame().stats().t > t1, "...and carries on from there");
    const t2 = Q.particleFlame().stats().t; Q.draw({ t: 500, st });
    ok(Q.particleFlame().stats().rebased === r1 + 1 && Q.particleFlame().stats().t - t2 < 0.05, "a long gap is rebased, not replayed"); }
  // (c) the other painters never take the new path, whatever st says
  { const D = makeCrystalPainter(), flagged = { ...base, stage: 3, stageT: 50, deathT: 100, floorClip: false, soulFlame: "particle" };
    for (let d = 0; d < 6; d += 0.5) D.draw({ t: 100 + d, st: flagged });
    ok(D.particleFlame() === null, "the death never builds the particle flame, even flagged");
    const Bd = makeCrystalPainter({ band: [0, 200] }); Bd.draw({ t: 5, st: { ...base, stage: 1, soulFlame: "particle" } });
    ok(Bd.particleFlame() === null, "a band painter never builds it");
    const src = await import("node:fs").then((fs) => ["crystal-death-show.js", "return-painter.js", "fall-painter.js", "crack-out-painter.js"].map((f) => fs.readFileSync(new URL("./" + f, import.meta.url), "utf8")));
    ok(src.every((x) => !/soulFlame/.test(x)), "no death / return / fall / crack-out file mentions the flag"); }
  // first-fall D2 (fix-batch-6b): warmFlame builds the real flame early; the first real frame then costs no build
  { const W = makeCrystalPainter(), st = { ...base, stage: 0, soulFlame: "particle" };
    ok(W.particleFlame() === null, "warm: a fresh painter has no flame yet");
    const ms = W.warmFlame();
    ok(ms > 0 && W.particleFlame() && W.particleFlame().stats().particles > 200, "warm: warmFlame builds the flame and it holds particles");
    ok(W.warmFlame() === 0, "warm: a second call is a no-op");
    const t0 = performance.now(), o = W.draw({ t: 30, st }), d = performance.now() - t0;
    ok(o.cRect && o.cRect[2] > o.cRect[0] && W.particleFlame().stats().rebased >= 1, "warm: the next real frame paints the crystal and rebases the gap");
    console.log(`warm flame: warmFlame ${ms.toFixed(1)} ms, first real frame after it ${d.toFixed(1)} ms`);
    const C = makeCrystalPainter(), t1 = performance.now(); C.draw({ t: 30, st }); console.log(`cold first particle frame ${(performance.now() - t1).toFixed(1)} ms`);
    const rt = await import("node:fs").then((fs) => fs.readFileSync(new URL("./crystal-runtime.js", import.meta.url), "utf8"));
    ok(/#warmFlameLater\(\)/.test(rt) && /warmFlame\(this\.id\)/.test(rt), "warm: the host asks for it once ready");
    const wk = await import("node:fs").then((fs) => fs.readFileSync(new URL("./crystal-worker.js", import.meta.url), "utf8"));
    ok(/m\.type === "warmflame"/.test(wk), "warm: the worker answers it"); }
  // the host + switch
  { const rt = await import("node:fs").then((fs) => fs.readFileSync(new URL("./crystal-runtime.js", import.meta.url), "utf8"));
    ok(/\(!show \|\| show\.particleFlame === true\) && this\.deathT == null && wantsParticle\("crystal", token\.id\)/.test(rt) && (rt.match(/soulFlame/g) ?? []).length === 1, "the host sets the flag in one place: idle (no show, no death)");
    const sw = await import("../shared/particle-flame/trial-switch.js"), G = globalThis.__FU_PARTICLE_FLAME__;
    ok(G && sw.trialMode() === "off" && G.get() === "off" && !sw.wantsParticle("crystal", "a") && !sw.wantsParticle("fragments", "a"), "switch: off by default");
    G.set("crystal"); ok(sw.wantsParticle("crystal", "a") && !sw.wantsParticle("fragments", "a"), "switch: crystal mode");
    G.set("fragments"); ok(!sw.wantsParticle("crystal", "a") && sw.wantsParticle("fragments", "a"), "switch: fragments mode");
    G.set("both"); ok(sw.wantsParticle("crystal", "a") && sw.wantsParticle("fragments", "a"), "switch: both");
    G.setToken("a", "current"); ok(!sw.wantsParticle("crystal", "a") && sw.wantsParticle("crystal", "b") && sw.tokenOverride("a") === "current", "switch: an override of current wins over the mode");
    G.set("off"); G.setToken("b", "particle"); ok(sw.wantsParticle("crystal", "b") && sw.wantsParticle("fragments", "b") && !sw.wantsParticle("crystal", "c"), "switch: an override of particle wins over off");
    G.setToken("b", null); ok(!sw.wantsParticle("crystal", "b") && G.set("nope") === false && G.get() === "off", "switch: null clears; a bad mode is refused");
    ok(JSON.stringify(G.status()) === JSON.stringify({ mode: "off", overrides: { a: "current" } }), "switch: status");
    sw._resetTrial(); }
}

// 13. the Dragon King's Ascension (nidhogg-ascension-show.js, gate 4): st.ascWhite / st.ascCracks change the crystal
//     ONLY when given (> 0); then the cracks leak white light and more crack sets show, the inside whitens
{
  const fnv = (h, u) => { for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
  const run = (extra) => { const Q = makeCrystalPainter(); let h = 2166136261; for (const stage of [0, 2, 3]) for (let k = 0; k < 4; k++) { const o = Q.draw({ t: 10 + k * 0.4, st: { ...base, stage, ...extra } }); h = fnv(fnv(h, new Uint32Array(o.color)), new Uint32Array(o.light)); } return h; };
  const plain = run({});
  ok(run({ ascWhite: 0, ascCracks: 0 }) === plain, "ascWhite / ascCracks 0: pixels identical to no keys");
  ok(run({ ascWhite: 0.5 }) !== plain && run({ ascCracks: 2 }) !== plain, "either key changes the frame");
  const Q = makeCrystalPainter(), at = (st) => { const o = Q.draw({ t: 12, st: { ...base, stage: 0, floorClip: false, ...st } }); return { C: new Uint32Array(o.color), L: new Uint32Array(o.light) }; };
  const p0 = at({}), pc = at({ ascCracks: 3 }), pw = at({ ascWhite: 0.6, ascCracks: 3 }), pf = at({ ascWhite: 1, ascCracks: 3.6 });
  ok(lightSum(pc.L) > lightSum(p0.L) * 1.2, `extra crack sets on an intact crystal: their beams give light (${lightSum(p0.L)} -> ${lightSum(pc.L)})`);
  ok(lightSum(pw.L) > lightSum(pc.L) * 1.15, `the white leaks from the cracks: more light (${lightSum(pc.L)} -> ${lightSum(pw.L)})`);
  ok(lightSum(pf.L) > lightSum(pw.L), "and more at full white");
  const whiteish = (C) => { let k = 0; for (let i = 0; i < n; i++) { const c = C[i]; if ((c >>> 24) === 255 && (c & 255) > 220 && ((c >>> 8) & 255) > 200 && ((c >>> 16) & 255) > 200) k++; } return k; };
  ok(whiteish(pf.C) > whiteish(p0.C) * 2, `the crystal whitens (${whiteish(p0.C)} -> ${whiteish(pf.C)} near-white px)`);
  const rt = await import("node:fs").then((fs) => fs.readFileSync(new URL("./crystal-runtime.js", import.meta.url), "utf8"));
  ok(/if \(show\.ascWhite > 0\) st\.ascWhite = show\.ascWhite;/.test(rt) && (rt.match(/st\.ascWhite =/g) ?? []).length === 1, "the host passes ascWhite only from a show's hold, only when > 0");
}

// idle 30 Hz / busy 60 Hz (2026-12-12): the rate rule is pinned in the source and its body is run on stand-in hosts
{
  const rt = runtimeSrc;
  ok(/const IDLE_HZ = 30;/.test(rt), "IDLE_HZ is 30");
  ok(/const hz = this\.#hz\(show, now \/ 1000\)/.test(rt) && /this\.#ask\(now, st, hz\);/.test(rt) && /this\.#ask\(performance\.now\(\), this\.lastSt, this\.hz, true\)/.test(rt), "step and the late re-ask both use #hz");
  const m = rt.match(/#hz\(show, s\) \{([\s\S]*?)\n  \}/);
  ok(!!m, "#hz found");
  if (m) {
    const mk = (mode) => new Function("channelMode", "LOCAL_HZ", "FX_HZ", "IDLE_HZ", `return function (show, s) {${m[1]}}`)(() => mode, 15, 60, 30);
    const f = mk("worker"), host = (o) => ({ deathT: null, dying: false, stageT: -1e9, hitT: null, ...o });
    ok(f.call(host({}), undefined, 100) === 30, "idle -> 30");
    ok(f.call(host({}), { alpha: 1 }, 100) === 60, "a show -> 60");
    ok(f.call(host({ hitT: 99.5 }), undefined, 100) === 60, "a recent hit -> 60");
    ok(f.call(host({ hitT: 98.5 }), undefined, 100) === 30, "an old hit -> 30");
    ok(f.call(host({ stageT: 99 }), undefined, 100) === 60, "a recent stage change -> 60");
    ok(f.call(host({ stageT: 97 }), undefined, 100) === 30, "an old stage change -> 30");
    ok(f.call(host({ deathT: 99 }), undefined, 100) === 60 && f.call(host({ dying: true }), undefined, 100) === 60, "death -> 60");
    ok(mk("local").call(host({}), undefined, 100) === 15, "local fallback keeps LOCAL_HZ");
  }
}

if (process.argv.includes("--perf")) {
  for (const [a, c] of [[0, 0], [0.5, 2], [1, 3.6]]) {
    const Q = makeCrystalPainter(), st = { ...base, stage: 0, floorClip: false, ascWhite: a, ascCracks: c };
    for (let k = 0; k < 60; k++) Q.draw({ t: 100 + k / 60, st });
    const ms = []; for (let k = 0; k < 240; k++) ms.push(Q.draw({ t: 101 + k / 60, st }).ms);
    ms.sort((x, y) => x - y);
    console.log(`perf ascension white ${a} cracks ${c} (stage 0; avg / p95 / worst ms): ${(ms.reduce((x, y) => x + y, 0) / ms.length).toFixed(2)} / ${ms[Math.floor(ms.length * 0.95)].toFixed(2)} / ${ms[ms.length - 1].toFixed(2)}`);
  }
  for (let stage = 0; stage <= 3; stage++) {
    for (let k = 0; k < 20; k++) paint(k / 30, { ...base, stage });
    const N = 90; let s = 0;
    for (let k = 0; k < N; k++) s += paint(1 + k / 30, { ...base, stage }).ms;
    console.log(`perf stage ${stage}: ${(s / N).toFixed(2)} ms/frame`);
  }
  for (const [a, b] of [[10.8, 13.4], [13.5, 17], [17, 18.2]]) {
    const N = 40; let s = 0;
    for (let k = 0; k < N; k++) s += paint(200 + a + ((b - a) * k) / N, { ...base, stage: 3, stageT: 50, deathT: 200, floorClip: false }).ms;
    console.log(`perf death ${a}-${b} s: ${(s / N).toFixed(2)} ms/frame`);
  }

  // the particle flame's share: the whole idle painter, flag off vs on, 600 frames at 1/60 s after a 240-frame warm-up
  for (const stage of [0, 3]) {
    const row = {};
    for (const flag of [false, true]) {
      const Q = makeCrystalPainter(), st = { ...base, stage, ...(flag ? { soulFlame: "particle" } : {}) };
      for (let k = 0; k < 240; k++) Q.draw({ t: 100 + k / 60, st });
      const ms = []; for (let k = 0; k < 600; k++) ms.push(Q.draw({ t: 104 + k / 60, st }).ms);
      ms.sort((a, b) => a - b); row[flag ? "on" : "off"] = [ms.reduce((a, b) => a + b, 0) / ms.length, ms[Math.floor(ms.length * 0.95)], ms[ms.length - 1]];
    }
    const f = (v) => v.map((x) => x.toFixed(2)).join(" / ");
    console.log(`perf particle flame, stage ${stage} (avg / p95 / worst ms): off ${f(row.off)} | on ${f(row.on)} | share ${f(row.on.map((x, i) => x - row.off[i]))}`);
  }
}

console.log(`${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
