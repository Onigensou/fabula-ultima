// Node checks for pix-layer.js: dirty box / clear / upload-rect logic, the step clock at 60 and 144 Hz displays,
// the sub-rect upload calls (WebGL2 + WebGL1 stubs), the merged colour+light pack round trip, and a GPU mirror that
// must equal the CPU buffer after every step (proves "this box U last box" erases what was painted before).
// Run: node pix-layer.test.mjs
import { resolvePixOpts, stepClock, DirtyBox, unionRect, PixBuffer, uploadSubRect, subRectResourceClass } from "./pix-layer.js";

let pass = 0, fail = 0;
const ok = (name, c, got) => { if (c) pass++; else { fail++; console.log("FAIL", name, got !== undefined ? JSON.stringify(got) : ""); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let seed = 12345; const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 1000000) / 1000000; };

// ── the ORIGINAL Soul Confluence painters (copied verbatim from soul-confluence.orig.js :278-294) ──
function origLayer(BW, BH) { return { col: new Uint8Array(BW * BH * 4), lit: new Uint8Array(BW * BH * 4), used: false, BW, BH }; }
function oPutRGB(L, i, j, r, g, b, a) {
  const BW = L.BW, BH = L.BH;
  i |= 0; j |= 0;
  if (i < 0 || j < 0 || i >= BW || j >= BH || a <= 0.01) return;
  L.used = true;
  const o = (j * BW + i) * 4, B = L.col, da = B[o + 3] / 255;
  if (a >= 0.999 || da <= 0) { B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = Math.round(Math.max(a, da * (1 - a) + a) * 255); return; }
  const oa = a + da * (1 - a), f = a / oa;
  B[o] = B[o] + (r - B[o]) * f; B[o + 1] = B[o + 1] + (g - B[o + 1]) * f; B[o + 2] = B[o + 2] + (b - B[o + 2]) * f; B[o + 3] = oa * 255;
}
function oLightRGB(L, i, j, r, g, b, k) {
  const BW = L.BW, BH = L.BH;
  i |= 0; j |= 0;
  if (i < 0 || j < 0 || i >= BW || j >= BH || k <= 0.01) return;
  L.used = true;
  const o = (j * BW + i) * 4, B = L.lit, a = Math.min(1, k) * 255;
  if (a > B[o + 3]) { B[o] = r; B[o + 1] = g; B[o + 2] = b; B[o + 3] = a; }
}
const randOps = (n, W, H, cx, cy, rad) => { const out = []; for (let k = 0; k < n; k++) out.push({ L: rnd() < 0.6, i: cx + (rnd() * 2 - 1) * rad, j: cy + (rnd() * 2 - 1) * rad, r: rnd() * 255 | 0, g: rnd() * 255 | 0, b: rnd() * 255 | 0, a: rnd() < 0.3 ? 1 : rnd() * 1.1 }); return out; };

// ── 1. options ──
{
  delete globalThis.__ONI_PIX;
  ok("opts default follow fxFrameRate 60", eq(resolvePixOpts(60), { hz: 60, fxHz: 60, dirty: true, merge: true }), resolvePixOpts(60));
  ok("opts default follow fxFrameRate 30", resolvePixOpts(30).hz === 30);
  ok("opts cfg.pix", eq(resolvePixOpts(60, { hz: 24, merge: false }), { hz: 24, fxHz: 60, dirty: true, merge: false }));
  globalThis.__ONI_PIX = { hz: "legacy", dirty: false };
  ok("opts debug global wins", eq(resolvePixOpts(60, { hz: 24, dirty: true }), { hz: "legacy", fxHz: 60, dirty: false, merge: true }));
  delete globalThis.__ONI_PIX;
}

// ── 2. step clock ──
const runClock = (hz, displayHz, secs, jitterMs, fxHz = 60) => {
  const C = stepClock(hz, { fxHz }); const frame = 1000 / displayHz; let sumDt = 0, gaps = [], last = null, ms = [], lastEl = null;
  for (let n = 0; n * frame <= secs * 1000; n++) {
    const el = n * frame + (n ? (rnd() * 2 - 1) * jitterMs : 0);
    const st = C.tick(el); if (st) { sumDt += st.dt; if (last != null) { gaps.push(n - last); ms.push(el - lastEl); } last = n; lastEl = el; }
  }
  return { steps: C.steps, renders: C.renders, sumDt, gaps, ms };
};
{
  const a = runClock(60, 60, 10, 3);
  ok("60 Hz rate on 60 Hz display: a step every frame (jitter 3 ms)", a.gaps.every((g) => g === 1), a.gaps.filter((g) => g !== 1).length);
  const b = runClock(30, 60, 10, 3);
  ok("30 Hz rate on 60 Hz display: every 2nd frame", b.gaps.every((g) => g === 2), b.gaps.filter((g) => g !== 2).length);
  const c = runClock(60, 144, 10, 2);
  ok("60 Hz rate on 144 Hz display: 60 steps/s (+-1)", Math.abs(c.steps - 601) <= 2, c.steps);
  ok("60 on 144: steps never closer than half a step, never further than a step + a frame + jitter", Math.min(...c.ms) >= 1000 / 120 && Math.max(...c.ms) <= 1000 / 60 + 1000 / 144 + 4, [Math.min(...c.ms), Math.max(...c.ms)]);
  const c0 = runClock(60, 144, 10, 0);
  ok("60 on 144 (vsync-exact): gaps of 2 or 3 frames", c0.gaps.every((g) => g === 2 || g === 3), [...new Set(c0.gaps)]);
  const d = runClock(30, 144, 10, 2);
  ok("30 Hz rate on 144 Hz display: 30 steps/s", Math.abs(d.steps - 301) <= 2, d.steps);
  const e = runClock(24, 60, 10, 2);
  ok("24 Hz rate on 60 Hz display: 24 steps/s", Math.abs(e.steps - 241) <= 2, e.steps);
  ok("time based: sum of dt = elapsed (60 on 144)", Math.abs(c.sumDt - 10) < 0.05, c.sumDt);
  ok("time based: sum of dt = elapsed (30 on 60)", Math.abs(b.sumDt - 10) < 0.05, b.sumDt);
  const L = runClock("legacy", 144, 10, 0, 60);
  ok("legacy throttle reproduces the old rate (72 steps/s on 144 Hz)", Math.abs(L.steps - 721) <= 3, L.steps);
  const L60 = runClock("legacy", 60, 10, 0, 60);
  ok("legacy at 60 on 60: every frame", L60.gaps.every((g) => g === 1));
  const C = stepClock(60); const f = C.tick(1000);
  ok("first step dt = one step", f && Math.abs(f.dt - 1 / 60) < 1e-9, f);
  ok("dt capped at 50 ms after a stall", C.tick(1500).dt === 0.05);
}

// ── 3. dirty box + clear + upload rect ──
{
  const b = new DirtyBox();
  ok("box starts empty", b.empty && unionRect(b) === null);
  b.add(5, 7).add(2, 9);
  ok("box add", eq(unionRect(b), { x: 2, y: 7, w: 4, h: 3 }), unionRect(b));
  const c = new DirtyBox().add(10, 1);
  ok("union", eq(unionRect(b, c, null, new DirtyBox()), { x: 2, y: 1, w: 9, h: 9 }));

  for (const merge of [false, true]) {
    const P = new PixBuffer(64, 40, { merge, dirty: true }), tag = merge ? " (merged)" : " (separate)";
    ok("nothing painted -> no upload" + tag, P.uploadRect() === null);
    P.clear(); for (let i = 10; i <= 20; i++) for (let j = 10; j <= 15; j++) P.putRGB(i, j, 200, 100, 50, 1);
    P.lightRGB(22, 12, 9, 9, 9, 0.5);
    ok("step 1 rect = painted box" + tag, eq(P.uploadRect(), { x: 10, y: 10, w: 13, h: 6 }), P.uploadRect());
    // a sentinel OUTSIDE every box must survive the clear (the clear touches the box rows only)
    const so = (2 * 64 + 50) * P.ps; P.col[so] = 77;
    P.clear();
    ok("clear zeroed the painted box" + tag, eq(P.colAt(15, 12), [0, 0, 0, 0]) && eq(P.litAt(22, 12), [0, 0, 0, 0]));
    ok("clear left pixels outside the box alone" + tag, P.col[so] === 77);
    P.col[so] = 0;
    P.putRGB(30, 30, 1, 2, 3, 1);
    ok("step 2 rect = this box U last box" + tag, eq(P.uploadRect(), { x: 10, y: 10, w: 21, h: 21 }), P.uploadRect());
    P.clear();
    ok("step 3 (nothing painted) still erases last box" + tag, eq(P.uploadRect(), { x: 30, y: 30, w: 1, h: 1 }));
    P.clear();
    ok("step 4 empty twice -> skip" + tag, P.uploadRect() === null);
    ok("texRect doubles x/w when merged" + tag, eq(P.texRect({ x: 3, y: 4, w: 5, h: 6 }), merge ? { x: 6, y: 4, w: 10, h: 6 } : { x: 3, y: 4, w: 5, h: 6 }));
  }
  // dirty off = the old rule: whole layer when used || shown, skip when empty twice; full-buffer fill
  const Q = new PixBuffer(32, 16, { merge: false, dirty: false });
  Q.clear(); Q.putRGB(3, 3, 9, 9, 9, 1);
  ok("legacy: used -> full rect", eq(Q.uploadRect(), { x: 0, y: 0, w: 32, h: 16 }));
  Q.clear();
  ok("legacy: shown last step -> full rect", eq(Q.uploadRect(), { x: 0, y: 0, w: 32, h: 16 }));
  Q.clear();
  ok("legacy: empty twice -> skip", Q.uploadRect() === null);
  ok("legacy clear bytes = whole buffers", Q.stats.clearBytes === 32 * 16 * 8, Q.stats.clearBytes);
}

// ── 4. painter parity with the original, both layouts ──
{
  const W = 97, H = 61, ops = randOps(4000, W, H, 48, 30, 40);
  const O = origLayer(W, H);
  for (const q of ops) q.L ? oLightRGB(O, q.i, q.j, q.r, q.g, q.b, q.a) : oPutRGB(O, q.i, q.j, q.r, q.g, q.b, q.a);
  for (const merge of [false, true]) {
    const P = new PixBuffer(W, H, { merge });
    for (const q of ops) q.L ? P.lightRGB(q.i, q.j, q.r, q.g, q.b, q.a) : P.putRGB(q.i, q.j, q.r, q.g, q.b, q.a);
    let bad = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const o = (j * W + i) * 4;
      if (!eq(P.colAt(i, j), Array.from(O.col.subarray(o, o + 4))) || !eq(P.litAt(i, j), Array.from(O.lit.subarray(o, o + 4)))) bad++; }
    ok("painters byte-identical to the original" + (merge ? " (merged)" : " (separate)"), bad === 0, bad);
    ok("used flag matches the original" + (merge ? " (merged)" : ""), P.used === O.used);
  }
}

// ── 5. merge pack / unpack round trip + the shader's texel mapping ──
{
  const W = 40, H = 20, ops = randOps(1500, W, H, 20, 10, 18);
  const S = new PixBuffer(W, H, { merge: false }), M = new PixBuffer(W, H, { merge: true });
  for (const q of ops) for (const P of [S, M]) q.L ? P.lightRGB(q.i, q.j, q.r, q.g, q.b, q.a) : P.putRGB(q.i, q.j, q.r, q.g, q.b, q.a);
  // unpack the atlas exactly as the shader addresses it: texel 2t = colour, 2t+1 = light, rows of 2W texels
  let bad = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const c = Array.from(M.col.subarray(((j * 2 * W) + 2 * i) * 4, ((j * 2 * W) + 2 * i) * 4 + 4));
    const l = Array.from(M.col.subarray(((j * 2 * W) + 2 * i + 1) * 4, ((j * 2 * W) + 2 * i + 1) * 4 + 4));
    if (!eq(c, S.colAt(i, j)) || !eq(l, S.litAt(i, j))) bad++;
  }
  ok("merged atlas unpacks to the separate colour + light", bad === 0, bad);
  // the shader: u = (t + 0.25) / W in an atlas 2W wide -> NEAREST texel floor(u * 2W) = 2t; (t + 0.75) / W -> 2t + 1.
  // Checked in float32 for every texel of a 4K-wide layer (K 1 on 3840 px + 4).
  const f = Math.fround; let badT = 0;
  for (const LW of [644, 964, 1284, 3844]) for (let t = 0; t < LW; t++) {
    const uc = f(f(t + 0.25) / LW), ul = f(f(t + 0.75) / LW);
    if (Math.floor(f(uc * 2 * LW)) !== 2 * t || Math.floor(f(ul * 2 * LW)) !== 2 * t + 1) badT++;
  }
  ok("shader texel addressing hits 2t / 2t+1 in float32", badT === 0, badT);
  // the blend: one pass (Cpm + Lpm, alpha Ca; ONE, 1-Ca) == two passes (NORMAL then ADD), 8-bit, clamped
  let badB = 0;
  for (let n = 0; n < 20000; n++) {
    const d = rnd(), ca = rnd() < 0.3 ? 0 : rnd(), cr = rnd() * ca, la = rnd(), lr = rnd() * la;
    const q = (x) => Math.round(Math.min(1, Math.max(0, x)) * 255);
    const two = q(q(d * (1 - ca) + cr) / 255 + lr), one = q(d * (1 - ca) + Math.min(1, cr + lr));
    if (Math.abs(two - one) > 1) badB++;
  }
  ok("one-pass RGB == two-pass RGB within 8-bit rounding", badB === 0, badB);
}

// ── 6. sub-rect upload calls ──
const glStub = (webgl2) => {
  const calls = [], st = {};
  const gl = { UNPACK_ALIGNMENT: 3317, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 37441, TEXTURE_2D: 3553, RGBA: 6408, UNSIGNED_BYTE: 5121,
    pixelStorei(k, v) { st[k] = v; calls.push(["pixelStorei", k, v]); },
    texSubImage2D(...a) { calls.push(["texSubImage2D", ...a.slice(0, 8), { len: a[8].length, rowLen: st[3314] || 0, skipPx: st[3316] || 0, skipRows: st[3315] || 0 }]); gl.last = { args: a, st: { ...st } }; } };
  if (webgl2) Object.assign(gl, { UNPACK_ROW_LENGTH: 3314, UNPACK_SKIP_ROWS: 3315, UNPACK_SKIP_PIXELS: 3316 });
  return { gl, calls, st };
};
{
  const texW = 10, H = 6, data = new Uint8Array(texW * H * 4).map((_, k) => k & 255);
  const A = glStub(true);
  const r = uploadSubRect(A.gl, { target: 3553, format: 6408, type: 5121, data, texW, rect: { x: 2, y: 1, w: 3, h: 4 }, premultiply: true });
  const t = A.calls.find((c) => c[0] === "texSubImage2D");
  ok("webgl2: one texSubImage2D of the rect", eq(t.slice(1, 8), [3553, 0, 2, 1, 3, 4, 6408]) && t[9].len === data.length, t);
  ok("webgl2: row length / skips set for the call", t[9].rowLen === 10 && t[9].skipPx === 2 && t[9].skipRows === 1, t[9]);
  ok("webgl2: skips reset to 0 after", A.st[3314] === 0 && A.st[3315] === 0 && A.st[3316] === 0);
  ok("webgl2: premultiply as PIXI sets it", A.st[37441] === true);
  ok("bytes = w x h x 4", r.bytes === 48 && r.calls === 1);
  const B = glStub(false);
  uploadSubRect(B.gl, { target: 3553, format: 6408, type: 5121, data, texW, rect: { x: 2, y: 1, w: 3, h: 4 } });
  const sent = B.gl.last.args[8]; let okc = sent.length === 48;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) for (let c = 0; c < 4; c++) if (sent[(j * 3 + i) * 4 + c] !== data[((1 + j) * texW + 2 + i) * 4 + c]) okc = false;
  ok("webgl1: rows copied into a tight scratch", okc);
  const C = glStub(true);
  uploadSubRect(C.gl, { target: 3553, format: 6408, type: 5121, data, texW, rect: { x: 0, y: 2, w: 10, h: 3 } });
  ok("full-width rect: contiguous rows, no row-length state", C.gl.last.args[8].length === 120 && !C.calls.some((c) => c[1] === 3314));
}

// ── 7. the PIXI resource (stub BufferResource) ──
{
  class BufferResource { constructor(data, o) { this.data = data; this.width = o.width; this.height = o.height; this.unpackAlignment = 4; this.fulls = 0; }
    upload(renderer, bt, glt) { this.fulls++; glt.width = bt.realWidth; glt.height = bt.realHeight; return true; } update() {} }
  const PIXI = { BufferResource, ALPHA_MODES: { UNPACK: 1 } };
  const Res = subRectResourceClass(PIXI);
  ok("resource class cached per PIXI", subRectResourceClass(PIXI) === Res);
  const stats = { calls: 0, bytes: 0, full: 0 }, data = new Uint8Array(8 * 4 * 4);
  const res = new Res(data, { width: 8, height: 4, stats });
  const { gl } = glStub(true); const renderer = { gl }, bt = { realWidth: 8, realHeight: 4, target: 3553, format: 6408, alphaMode: 1 }, glt = { width: 0, height: 0, type: 5121 };
  res.addRect({ x: 1, y: 1, w: 2, h: 1 });
  res.upload(renderer, bt, glt);
  ok("first upload allocates whole (stock path)", res.fulls === 1 && stats.full === 1 && res.pending === null);
  res.addRect({ x: 1, y: 1, w: 2, h: 1 }); res.addRect({ x: 5, y: 2, w: 1, h: 2 });
  ok("pending rects union until uploaded", eq(res.pending, { x: 1, y: 1, w: 5, h: 3 }), res.pending);
  res.upload(renderer, bt, glt);
  ok("then a sub-rect upload of the union", res.fulls === 1 && eq(gl.last.args.slice(2, 6), [1, 1, 5, 3]) && stats.bytes === 8 * 4 * 4 + 5 * 3 * 4, gl.last.args.slice(2, 6));
  res.upload(renderer, bt, glt);
  ok("no pending rect -> stock full upload", res.fulls === 2);
}

// ── 8. GPU mirror: after every step the 'GPU' texture equals the CPU buffer (erase + paint correctness) ──
{
  for (const merge of [false, true]) {
    const W = 80, H = 50, P = new PixBuffer(W, H, { merge, dirty: true });
    const texW = P.texW, gpuCol = new Uint8Array(texW * H * 4), gpuLit = merge ? gpuCol : new Uint8Array(texW * H * 4);
    const apply = (gpu, src, a) => { const [target, lvl, x, y, w, h] = a.args, d = a.args[8], st = a.st, rl = st[3314] || w;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 4; c++) {
        const s = (st[3314] ? ((st[3315] + j) * rl + st[3316] + i) : (j * w + i)) * 4 + c; gpu[((y + j) * texW + x + i) * 4 + c] = d[s]; } };
    let bad = 0;
    for (let step = 0; step < 60; step++) {
      P.clear();
      const cx = 10 + step, cy = 25 + 15 * Math.sin(step / 5), n = step % 7 === 3 ? 0 : 200;   // some empty steps
      for (const q of randOps(n, W, H, cx, cy, 6 + (step % 4) * 3)) q.L ? P.lightRGB(q.i, q.j, q.r, q.g, q.b, q.a) : P.putRGB(q.i, q.j, q.r, q.g, q.b, q.a);
      const r = P.uploadRect();
      if (r) {
        const tr = P.texRect(r);
        for (const [gpu, src] of merge ? [[gpuCol, P.col]] : [[gpuCol, P.col], [gpuLit, P.lit]]) { const { gl } = glStub(true);
          uploadSubRect(gl, { target: 3553, format: 6408, type: 5121, data: src, texW, rect: tr }); apply(gpu, src, gl.last); }
      }
      for (let k = 0; k < gpuCol.length; k++) if (gpuCol[k] !== P.col[k] || (!merge && gpuLit[k] !== P.lit[k])) { bad++; break; }
    }
    ok("GPU mirror == CPU buffer after every step" + (merge ? " (merged)" : " (separate)"), bad === 0, bad);
  }
}

console.log(`pix-layer: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
