// ============================================================================
// The Dragon King's Ascension: the closing TEXT (text v2, 2026-12-13). Pure DOM + 2D canvas (no Foundry, no PIXI), so
// the standalone preview (tools/handoffs/ascension-text-preview/) runs this very file.
//
// The lines fade in one at a time (per-line alpha), hold, then Nidhogg's SOUL-GREEN fire eats the text ONE CHARACTER AT
// A TIME (per-character burn, 2026-12-13, the user: "burn only the characters, slower per character, spreading across
// several without waiting for the earlier ones to vanish"). Every non-space glyph has its own clock: it ignites at its
// own start (the ignition spreads bottom-left -> top-right across the text block over ASC_CHAR_BURN.spread s, plus a
// small seeded jitter) and burns for ASC_CHAR_BURN.charBurn s: first it tints green, then its own ragged front (the
// distance along a bottom-left -> top-right direction inside the glyph + fractal value noise, quantised to small pixel
// blocks) crosses it: a white-hot edge with flickering green flame tongues (a rising noise), a bright green band, and
// behind it a few crumbling embers, then nothing. Many glyphs burn at once, at different stages. The fire lives ONLY on
// the glyphs' own pixels: the empty space stays black (only the seeded sparks / ash flecks, born on glyph pixels where
// the front passes, drift up-right over it and die within ~0.5 s).
//
// draw(lines, burn) is a PURE function of its inputs (the show's stills rig seeks its clock): no clock, no Math.random at
// draw time, and it redraws only when its inputs change (the long hold costs nothing). The burn's data (the text's alpha
// mask, each pixel's burn TIME, the sparks) is made ONCE: on the first draw with every line fully in (the static hold, an
// unseen frame) or, at the latest, on the first burn frame. Every pixel's key is the time (s into the burn) at which its
// glyph's front reaches it, so one sorted array serves every glyph at once: a burn frame touches only the pixels whose
// key is near now (a binary search finds the range) and uploads only the dirty 64 px tiles.
// ============================================================================

export const ASC_TEXT_STYLE = Object.freeze({
  font: "34px Georgia, serif", lineH: 52, color: [0xe8, 0xe8, 0xe8], maxW: 900, maxVW: 0.8, pad: 64, zIndex: 10041,
});

/**
 * The per-character burn's timing (s). spread: the ignition's travel over the text block (a glyph's start = spread x its
 * position along the block's bottom-left -> top-right diagonal, 0..1, + a seeded jitter of up to ±jitter, clamped to
 * [0, spread]) · charBurn: one glyph's whole burn (tint in -> front across -> last ember out). The burn window
 * (nidhogg-ascension.js ASC_T.burn) = spread + charBurn; draw's burn 0..1 maps onto it.
 */
export const ASC_CHAR_BURN = Object.freeze({ spread: 1.0, charBurn: 0.7, jitter: 0.06 });

/**
 * The burn's look. angle: the front's direction inside a glyph (deg above the +x axis; BL -> TR) · block: the front's
 * pixel block (px) · noise: [scale px, amplitude px] octaves (smooth, smooth, blocky) of the front's raggedness · the
 * glyph's clock (s, summing with the front's crossing to ASC_CHAR_BURN.charBurn): tint (the letter tints green ahead of
 * the front), band (the bright green band just ahead of it), ember (crumbling embers behind it) · tongue: how far (s) the
 * flame tongues lick ahead of the edge (a rising noise, pure in burn) · sparks / ash: counts · life: s [min, max]
 */
export const ASC_BURN = Object.freeze({
  angle: 66, block: 2,
  noise: Object.freeze([[12, 5], [5, 3], [2, 2]]),
  tint: 0.12, band: 0.09, ember: 0.12, tongue: 0.12,
  sparks: 340, ash: 90, life: Object.freeze([0.28, 0.5]),
});

// colours (the soul flame: crystal / fragment green)
const C_FRONT = [0xf4, 0xff, 0xf6], C_HOT = [0xa6, 0xff, 0x9c], C_DEEP = [0x4f, 0xe0, 0x7a], C_TINT = [0x9c, 0xf0, 0xb0];
const C_EMBER = [0x3c, 0xcf, 0x6a], C_CHAR = [0x12, 0x5a, 0x2a];
const SPARK_COLS = ["#f4fff6", "#d8ffd6", "#a6ff9c", "#7cf08c", "#4fe07a", "#36b861", "#238a47", "#155e30"];
const ASH_COLS = ["#a9c4ae", "#8aa690", "#6c8873", "#536b59", "#3d5143", "#2c3b31", "#1f2a23", "#141b17"];

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s), c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const mix = (p, q, k) => p + (q - p) * k;
/** The indices of vals in ascending order, O(n): vals are first rounded IN PLACE to 1/Q (a counting sort on that grid is exact). */
function orderOf(vals, Q = 8) {
  const n = vals.length;
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < n; i++) { const v = Math.round(vals[i] * Q) / Q; vals[i] = v; if (v < mn) mn = v; if (v > mx) mx = v; }
  const nb = n ? Math.round((mx - mn) * Q) + 2 : 1, start = new Uint32Array(nb), ord = new Uint32Array(n);
  for (let i = 0; i < n; i++) start[Math.round((vals[i] - mn) * Q) + 1]++;
  for (let b = 1; b < nb; b++) start[b] += start[b - 1];
  for (let i = 0; i < n; i++) ord[start[Math.round((vals[i] - mn) * Q)]++] = i;
  return ord;
}

/** Pure. Word-wrap the lines to maxW with measure(text) -> px. -> [{ text, src }] (src = the source line's index; an empty line stays one empty row). */
export function wrapLines(lines, maxW, measure) {
  const out = [];
  lines.forEach((line, src) => {
    const words = String(line ?? "").split(/\s+/).filter(Boolean);
    if (!words.length) { out.push({ text: "", src }); return; }
    let cur = "";
    for (const w of words) {
      const next = cur ? cur + " " + w : w;
      if (cur && measure(next) > maxW) { out.push({ text: cur, src }); cur = w; } else cur = next;
    }
    out.push({ text: cur, src });
  });
  return out;
}

/**
 * Pure. The glyph boxes of centred rows: [{ row, x0, x1 }] for every NON-SPACE character (CSS px; x from the prefix
 * widths, so kerning counts). rows: [{ text }] · cx: the rows' centre x · measure(text) -> px.
 */
export function glyphBoxes(rows, cx, measure) {
  const out = [];
  rows.forEach((r, row) => {
    const t = String(r?.text ?? "");
    if (!t) return;
    const left = cx - measure(t) / 2;
    let prev = 0;
    for (let c = 0; c < t.length; c++) {
      const w = measure(t.slice(0, c + 1));
      if (t[c].trim()) out.push({ row, x0: left + prev, x1: left + w });
      prev = w;
    }
  });
  return out;
}

/**
 * createAscensionText(parent, { lines, seed, burnS, dpr, width }) -> { el, draw(lines, burn), prepare(), destroy(), info() }
 *  lines: the text rows (an empty string = a spacer row); draw's `lines` = the alphas of the NON-EMPTY rows in order.
 *  burnS: the burn window's real length in seconds (the sparks' lifetimes are real seconds; default spread + charBurn).
 */
export function createAscensionText(parent = document.body, opts = {}) {
  const S = ASC_TEXT_STYLE, B = ASC_BURN, CB = ASC_CHAR_BURN;
  const NOM = CB.spread + CB.charBurn;   // the burn's nominal length (s): draw's burn 1 = NOM s in
  // a glyph: the tint + band lead, the front's crossing, the last embers (0.01 s spare: all gone by burn = 1)
  const LEAD = B.band + B.tint, CROSS = Math.max(0.05, CB.charBurn - LEAD - B.ember - 0.01);
  const rows = (opts.lines ?? []).map(String);
  const seed = (opts.seed ?? 0x5ee1) | 0, burnS = Math.max(0.1, Number(opts.burnS) || NOM);
  const dpr = Math.max(1, Math.min(3, Number(opts.dpr) || globalThis.devicePixelRatio || 1));
  const vw = Number(globalThis.innerWidth) || 1280;
  const maxW = Math.round(Math.min(S.maxW, S.maxVW * vw));
  // the source row -> the index in draw's `lines` (non-empty rows only)
  const alphaOf = []; let k = 0;
  for (const r of rows) alphaOf.push(r.trim() ? k++ : -1);
  const nAlpha = k;

  const meas = document.createElement("canvas").getContext("2d");
  meas.font = S.font;
  const measure = (t) => meas.measureText(t).width;
  const vis = wrapLines(rows, maxW, measure);
  const P = S.pad, cssW = maxW + 2 * P, cssH = vis.length * S.lineH + 2 * P;
  const W = Math.round(cssW * dpr), H = Math.round(cssH * dpr);

  const el = document.createElement("div");
  el.id = "fud-nidhogg-ascension-text";
  Object.assign(el.style, { position: "fixed", left: "50%", top: "50%", transform: "translate(-50%, -50%)", width: cssW + "px", height: cssH + "px", pointerEvents: "none", zIndex: String(S.zIndex) });
  const mk = (w, h, style = {}) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    Object.assign(c.style, { position: "absolute", left: "0", top: "0", width: cssW + "px", height: cssH + "px", pointerEvents: "none", ...style });
    el.append(c); return c;
  };
  // the text (the fire is drawn INTO the glyph pixels); over it: sparks + ash
  const textCv = mk(W, H);
  const sparkCv = mk(W, H);
  const tctx = textCv.getContext("2d"), sctx = sparkCv.getContext("2d");
  parent.append(el);

  const rowY = (i) => P + i * S.lineH + S.lineH / 2;
  const paintText = (g, alphas) => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);
    g.font = S.font; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = `rgb(${S.color.join(",")})`;
    vis.forEach((r, i) => {
      if (!r.text) return;
      const a = alphas ? (alphas[alphaOf[r.src]] ?? 0) : 1;
      if (a <= 0) return;
      g.globalAlpha = Math.min(1, a);
      g.fillText(r.text, cssW / 2, rowY(i));
    });
    g.globalAlpha = 1;
  };

  // ── the burn's data (made once) ─────────────────────────────────────────────
  // prepSteps() is a generator: idle slices (prepIdle, from creation) or, if a burn frame comes first, prepare() drains it
  let D = null, prepMs = 0, prepMaxSlice = 0, prepSlices = 0, prepSyncMs = 0, gen = null, dead = false;
  function* prepSteps() {
    const off = document.createElement("canvas"); off.width = W; off.height = H;
    const og = off.getContext("2d", { willReadFrequently: true });
    paintText(og, null);
    yield;
    // the glyphs (non-space characters) and, per row, every CSS column -> the nearest glyph of that row
    const G = glyphBoxes(vis, cssW / 2, measure), NG = G.length;
    const colsW = Math.ceil(cssW) + 1, rowCol = vis.map(() => null);
    for (let i = 0; i < vis.length; i++) {
      const gi = []; for (let g = 0; g < NG; g++) if (G[g].row === i) gi.push(g);
      if (!gi.length) continue;
      const col = new Int32Array(colsW);
      for (let x = 0, q = 0; x < colsW; x++) {
        const xc = x + 0.5;
        while (q + 1 < gi.length && G[gi[q + 1]].x0 <= xc) q++;
        // xc lies at/after glyph q's start (or before the first): pick q or q+1 by the distance to their boxes
        let best = gi[q];
        if (q + 1 < gi.length) { const a = G[gi[q]], b = G[gi[q + 1]]; if (Math.max(0, xc - a.x1) > Math.max(0, b.x0 - xc)) best = gi[q + 1]; }
        col[x] = best;
      }
      rowCol[i] = col;
    }
    yield;
    const src = og.getImageData(0, 0, W, H).data;
    let n = 0;
    for (let i = 3; i < src.length; i += 4) { if ((i & 0xfffff) === 3) yield; if (src[i]) n++; }
    yield;
    const pixU = new Uint32Array(n), aU = new Uint8Array(n), lineU = new Uint8Array(n), thrU = new Float32Array(n), spU = new Uint8Array(n), glU = new Uint16Array(n);
    // the text block's tight box (device px)
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let p = 0, j = 0; p < W * H; p++) {
      if ((p & 0x3ffff) === 0) yield;
      if (!src[p * 4 + 3]) continue;
      const x = p % W, y = (p / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      pixU[j++] = p;
    }
    const bx0 = x0 / dpr, bx1 = (x1 + 1) / dpr, by0 = y0 / dpr, by1 = (y1 + 1) / dpr;
    // each glyph's ignition: spread x its centre's position along the block's BL -> TR diagonal (0..1) + a seeded jitter
    const dw = bx1 - bx0, dh = by1 - by0, dd = dw * dw + dh * dh || 1;
    const gPos = new Float32Array(NG); let pMin = Infinity, pMax = -Infinity;
    for (let g = 0; g < NG; g++) {
      const cx = (G[g].x0 + G[g].x1) / 2, cy = rowY(G[g].row);
      gPos[g] = ((cx - bx0) * dw + (by1 - cy) * dh) / dd;
      if (gPos[g] < pMin) pMin = gPos[g]; if (gPos[g] > pMax) pMax = gPos[g];
    }
    const gStart = new Float32Array(NG);
    for (let g = 0; g < NG; g++) {
      const pos = pMax > pMin ? (gPos[g] - pMin) / (pMax - pMin) : 0;
      gStart[g] = Math.max(0, Math.min(CB.spread, CB.spread * pos + (hash2(g, 7, seed + 5) * 2 - 1) * CB.jitter));
    }
    // the front inside a glyph: px along the travel + noise, quantised to `block` px (a torn, pixel-ish edge)
    const ang = (B.angle * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang), blk = B.block;
    const [[s1, A1], [s2, A2], [s3, A3]] = B.noise;
    const gMin = new Float32Array(NG).fill(Infinity), gMax = new Float32Array(NG).fill(-Infinity);
    for (let j = 0; j < n; j++) {
      if ((j & 4095) === 0) yield;
      const p = pixU[j], x = p % W, y = (p / W) | 0, xc = x / dpr, yc = y / dpr;
      aU[j] = src[p * 4 + 3];
      const row = Math.max(0, Math.min(vis.length - 1, Math.floor((yc - P) / S.lineH)));
      lineU[j] = Math.max(0, alphaOf[vis[row].src]);
      const col = rowCol[row], g = col ? col[Math.min(colsW - 1, xc | 0)] : 0;
      glU[j] = g;
      const qx = Math.floor(xc / blk) * blk + blk / 2, qy = Math.floor(yc / blk) * blk + blk / 2;
      const t = qx * ca - qy * sa
        + (vnoise(qx / s1, qy / s1, seed + 11) - 0.5) * 2 * A1 + (vnoise(qx / s2, qy / s2, seed + 23) - 0.5) * 2 * A2
        + (hash2(Math.floor(qx / s3), Math.floor(qy / s3), seed + 37) - 0.5) * 2 * A3;
      thrU[j] = t;
      if (t < gMin[g]) gMin[g] = t; if (t > gMax[g]) gMax[g] = t;
      spU[j] = Math.floor(hash2(Math.floor(xc / blk), Math.floor(yc / blk), seed + 51) * 255);
    }
    // each pixel's key = the time (s into the burn) its glyph's front reaches it: start + the lead + the crossing x its
    // share of the glyph's own range
    for (let j = 0; j < n; j++) {
      if ((j & 16383) === 0) yield;
      const g = glU[j], r = gMax[g] - gMin[g];
      thrU[j] = gStart[g] + LEAD + CROSS * (r > 1e-3 ? (thrU[j] - gMin[g]) / r : 0);
    }
    // the text pixels in key order (keys on a 1/2048 s grid)
    const ord = orderOf(thrU, 2048);
    yield;
    const pix = new Uint32Array(n), al = new Uint8Array(n), line = new Uint8Array(n), thr = new Float32Array(n), sp = new Uint8Array(n), px = new Uint16Array(n), py = new Uint16Array(n);
    for (let r = 0; r < n; r++) {
      const j = ord[r];
      pix[r] = pixU[j]; al[r] = aU[j]; line[r] = lineU[j]; thr[r] = thrU[j]; sp[r] = spU[j];
      px[r] = pixU[j] % W; py[r] = (pixU[j] / W) | 0;
    }
    yield;
    // the colour LUT over d = key - now (s) in [-ember, band + tint): rgb + an alpha multiplier
    const LUTN = 512, dLo = -B.ember, dHi = LEAD, lutK = LUTN / (dHi - dLo);
    const lr = new Uint8Array(LUTN), lg = new Uint8Array(LUTN), lb = new Uint8Array(LUTN), lam = new Float32Array(LUTN);
    for (let i = 0; i < LUTN; i++) {
      const d = dLo + (i + 0.5) / lutK;
      let c, am;
      if (d < 0) { const e = 1 + d / B.ember; c = [0, 1, 2].map((q) => mix(C_CHAR[q], C_EMBER[q], e)); am = 0.95 * Math.pow(e, 1.3); }
      else if (d < B.band) {
        const u = d / B.band;   // 0 = the front .. 1 = the band's far edge
        c = u < 0.3 ? [0, 1, 2].map((q) => mix(C_FRONT[q], C_HOT[q], u / 0.3)) : [0, 1, 2].map((q) => mix(C_HOT[q], C_DEEP[q], (u - 0.3) / 0.7));
        am = 1.7;
      } else {
        const u = (d - B.band) / B.tint;   // 0 = at the band .. 1 = plain text
        c = u < 0.35 ? [0, 1, 2].map((q) => mix(C_DEEP[q], C_TINT[q], u / 0.35)) : [0, 1, 2].map((q) => mix(C_TINT[q], S.color[q], (u - 0.35) / 0.65));
        am = u < 0.35 ? mix(1.4, 1, u / 0.35) : 1;
      }
      lr[i] = c[0]; lg[i] = c[1]; lb[i] = c[2]; lam[i] = am;
    }
    yield;
    // sparks + ash: seeded, born on a glyph pixel when the front passes it; every one dead by burn = 1
    const rnd = mulberry32(seed ^ 0x9e3779b9);
    const NS = n ? B.sparks + B.ash : 0, rs = burnS / NOM;   // rs: real s per nominal s
    const sx = new Float32Array(NS), sy = new Float32Array(NS), sb = new Float32Array(NS), sl = new Float32Array(NS), svx = new Float32Array(NS), svy = new Float32Array(NS), sph = new Float32Array(NS), ssz = new Uint8Array(NS), sash = new Uint8Array(NS);
    for (let i = 0; i < NS; i++) {
      const ash = i >= B.sparks, r = Math.floor(rnd() * n);
      sx[i] = px[r] / dpr; sy[i] = py[r] / dpr;
      sb[i] = Math.max(0, Math.min(1, thr[r] / NOM));
      const life = ash ? mix(B.life[0] * 1.3, B.life[1] * 1.3, rnd()) : mix(B.life[0], B.life[1], rnd());
      sl[i] = Math.max(0.05, Math.min(life * rs, (1 - sb[i]) * burnS - 0.02));
      const sp2 = ash ? mix(16, 40, rnd()) : mix(40, 110, rnd()), dir = ((ash ? mix(40, 80, rnd()) : mix(35, 85, rnd())) * Math.PI) / 180;
      svx[i] = Math.cos(dir) * sp2; svy[i] = -Math.sin(dir) * sp2;
      sph[i] = rnd() * 6.283; ssz[i] = ash ? (rnd() < 0.5 ? 2 : 3) : rnd() < 0.7 ? 2 : 1; sash[i] = ash ? 1 : 0;
    }
    yield;
    const img = tctx.createImageData(W, H), buf = img.data;
    const TX = Math.ceil(W / 64), TY = Math.ceil(H / 64);   // dirty 64 px tiles (uploaded as runs per tile row)
    D = { n, pix, al, line, thr, sp, px, py, fA: 0, lr, lg, lb, lam, LUTN, dLo, dHi, lutK,
      NS, sx, sy, sb, sl, svx, svy, sph, ssz, sash, img, buf, TX, TY, dirty: new Uint8Array(TX * TY),
      bufF: 0, bufLines: new Float32Array(Math.max(1, nAlpha)).fill(1), box: { x0: bx0, x1: bx1, y0: by0, y1: by1 }, glyphs: NG,
      startMin: NG ? Math.min(...gStart) : 0, startMax: NG ? Math.max(...gStart) : 0 };
    // the buffer starts as the untouched text, every line in (what the fade path shows during the hold)
    for (let r = 0; r < n; r++) { const o = pix[r] * 4; buf[o] = S.color[0]; buf[o + 1] = S.color[1]; buf[o + 2] = S.color[2]; buf[o + 3] = al[r]; }
  }
  const runSlice = (budgetMs) => {
    if (D || dead) return true;
    gen ??= prepSteps();
    const a = performance.now();
    let done = false, b = a, step = 0;
    // one step at least; another only if it should still fit the budget (a step is <= ~6 ms at dpr 2)
    do { done = gen.next().done; const n = performance.now(); step = Math.max(step, n - b); b = n; } while (!done && b - a + step < budgetMs);
    const ms = performance.now() - a; prepMs += ms;
    if (budgetMs === Infinity) prepSyncMs += ms; else { prepSlices++; if (ms > prepMaxSlice) prepMaxSlice = ms; }
    return done;
  };
  /** Make the burn's data now (drains whatever the idle slices left). */
  function prepare() { if (!D) runSlice(Infinity); return D; }
  // idle slices (one step of <= ~6 ms each, mostly far less), started by the first draw with every line in: the static
  // hold (4.5 s of unchanging text on black) pays for it, no animated frame does. When done, the canvas shows the buffer
  // itself (same pixels), so the first burn frame uploads only its dirty tiles.
  const ric = globalThis.requestIdleCallback ? (fn) => globalThis.requestIdleCallback(fn, { timeout: 200 }) : (fn) => setTimeout(fn, 30);
  let idleOn = false;
  const prepIdle = (dl) => {
    if (D || dead) return;
    const left = dl?.timeRemaining ? Math.max(1, Math.min(4, dl.timeRemaining() - 1)) : 3;
    if (!runSlice(left)) { ric(prepIdle); return; }
    if (last.mode === "fade" && !canvasIsBuf) drawFade();
  };
  const startIdlePrep = () => { if (idleOn || D || dead || opts.idlePrep === false) return; idleOn = true; ric(prepIdle); };

  // ── drawing ─────────────────────────────────────────────────────────────────
  const lineA = new Float32Array(Math.max(1, nAlpha));
  const last = { burn: -1, lines: new Float32Array(Math.max(1, nAlpha)).fill(-1), mode: "none" };
  let drawMs = 0, maxMs = 0, draws = 0, sparkDirty = false, alive = 0, canvasIsBuf = false;
  const sameAsBuf = () => { for (let i = 0; i < nAlpha; i++) if (D.bufLines[i] !== lineA[i]) return false; return true; };

  // write the pixels j in [j0, j1) for the time f (s into the burn); mark the dirty tiles
  function writeRange(j0, j1, f) {
    const { thr, pix, al, line, sp, px, py, lr, lg, lb, lam, LUTN, dLo, lutK, buf, dirty, TX } = D;
    const C0 = S.color[0], C1 = S.color[1], C2 = S.color[2], tongueTop = Math.min(D.dHi, B.band + B.tongue), blk = B.block, rise = f * 140;
    for (let j = j0; j < j1; j++) {
      let d = thr[j] - f;
      const o = pix[j] * 4, la = lineA[line[j]];
      if (d < dLo || la <= 0) buf[o + 3] = 0;
      else {
        // flame tongues: just ahead of the edge the front licks forward by a rising noise (pure in f)
        if (d >= 0 && d < tongueTop) {
          const qx = Math.floor(px[j] / dpr / blk), qy = Math.floor(py[j] / dpr / blk);
          const fl = vnoise(qx / 1.5, (qy * blk + rise) / 8, seed + 97);   // narrow, tall, rising: flame streaks
          d -= B.tongue * fl * fl; if (d < 0) d = 0;
        }
        const li = ((d - dLo) * lutK) | 0;
        if (li >= LUTN) { buf[o] = C0; buf[o + 1] = C1; buf[o + 2] = C2; buf[o + 3] = al[j] * la; }
        else {
          let am = lam[li] * la;
          if (d < 0) am *= sp[j] > 110 ? sp[j] / 255 : 0;   // the glyph crumbles: speckled embers
          buf[o] = lr[li]; buf[o + 1] = lg[li]; buf[o + 2] = lb[li];
          const v = al[j] * am; buf[o + 3] = v > 255 ? 255 : v;
        }
      }
      dirty[(py[j] >> 6) * TX + (px[j] >> 6)] = 1;
    }
  }
  const lowerBound = (v) => { const t = D.thr; let lo = 0, hi = D.n; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < v) lo = m + 1; else hi = m; } return lo; };

  const tm = { write: 0, put: 0, spark: 0, n: 0 };
  function drawBurn(burn) {
    prepare();
    let q0 = performance.now(), q1;
    const f = D.fA + burn * NOM;   // s into the burn
    D.dirty.fill(0);
    let sameLines = !!D.bufLines;
    if (sameLines) for (let i = 0; i < nAlpha; i++) if (D.bufLines[i] !== lineA[i]) { sameLines = false; break; }
    let full = false;
    if (!sameLines) {
      writeRange(0, D.n, f); full = true;
    } else {
      // every pixel whose key is near the last time or this one (between them included): the rest is unchanged
      const lo = lowerBound(Math.min(f, D.bufF) + D.dLo - 1e-3), hi = lowerBound(Math.max(f, D.bufF) + D.dHi + 1e-3);
      writeRange(lo, hi, f);
      // the canvas must show the buffer outside the dirty tiles (fillText's own pixels differ by rounding on the AA edges)
      if (!canvasIsBuf) full = true;
    }
    D.bufF = f; D.bufLines.set(lineA);
    q1 = performance.now(); tm.write += q1 - q0; q0 = q1;
    if (full) { tctx.setTransform(1, 0, 0, 1, 0, 0); tctx.putImageData(D.img, 0, 0); }
    else {
      const { dirty, TX, TY } = D;
      for (let ty = 0; ty < TY; ty++) for (let tx = 0; tx < TX; tx++) {
        if (!dirty[ty * TX + tx]) continue;
        let e = tx; while (e + 1 < TX && dirty[ty * TX + e + 1]) e++;
        tctx.putImageData(D.img, 0, 0, tx * 64, ty * 64, (e - tx + 1) * 64, 64);
        tx = e;
      }
    }
    canvasIsBuf = true;
    q1 = performance.now(); tm.put += q1 - q0; q0 = q1;
    // sparks + ash: pure in burn (age = (burn - birth) x burnS)
    if (sparkDirty) { sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, W, H); }
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    alive = 0;
    const { NS, sx, sy, sb, sl, svx, svy, sph, ssz, sash } = D;
    for (let i = 0; i < NS; i++) {
      const age = (burn - sb[i]) * burnS;
      if (age < 0 || age >= sl[i]) continue;
      const p = age / sl[i], ash = sash[i];
      const x = sx[i] + svx[i] * age + Math.sin(sph[i] + age * (ash ? 7 : 13)) * (ash ? 3 : 1.6);
      const y = sy[i] + svy[i] * age - (ash ? 10 : 55) * age * age;
      const cols = ash ? ASH_COLS : SPARK_COLS;
      sctx.fillStyle = cols[Math.min(7, (p * 8) | 0)];
      sctx.globalAlpha = ash ? 0.85 * (1 - p) : Math.min(1, 1.6 * (1 - p));
      const z = ssz[i] > 1 && p > 0.6 && !ash ? ssz[i] - 1 : ssz[i];
      sctx.fillRect(Math.round(x), Math.round(y), z, z);
      alive++;
    }
    sctx.globalAlpha = 1;
    sparkDirty = alive > 0;
    tm.spark += performance.now() - q0; tm.n++;
  }

  function drawFade() {
    // the hold (every line in, the buffer untouched): show the buffer itself, so the first burn frame uploads only its tiles
    if (D && D.bufF === D.fA && sameAsBuf()) { if (!canvasIsBuf) { tctx.putImageData(D.img, 0, 0); canvasIsBuf = true; } }
    else { paintText(tctx, lineA); canvasIsBuf = false; }
    if (sparkDirty) { sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, W, H); sparkDirty = false; }
  }

  /** Pure in (lines, burn). lines: the non-empty rows' alphas (0..1); burn 0..1 (0 = untouched, 1 = all gone). */
  function draw(lines, burn) {
    burn = Math.max(0, Math.min(1, Number(burn) || 0));
    let changed = burn !== last.burn;
    for (let i = 0; i < nAlpha; i++) {
      const a = Math.max(0, Math.min(1, Number(lines?.[i]) || 0));
      lineA[i] = a; if (a !== last.lines[i]) changed = true;
    }
    if (!changed) return false;
    const a0 = performance.now();
    let allIn = nAlpha > 0; for (let i = 0; i < nAlpha; i++) if (lineA[i] < 1) allIn = false;
    if (burn > 0) { drawBurn(burn); last.mode = "burn"; }
    else { drawFade(); last.mode = "fade"; if (allIn && !D) startIdlePrep(); }
    last.burn = burn; last.lines.set(lineA);
    drawMs = performance.now() - a0; draws++;
    if (last.mode === "burn" && drawMs > maxMs) maxMs = drawMs;
    return true;
  }

  function destroy() { dead = true; try { el.remove(); } catch { /* gone */ } D = null; gen = null; }

  function info() {
    return { cssW, cssH, dpr, w: W, h: H, rows: vis.length, px: D?.n ?? 0, glyphs: D?.glyphs ?? 0, startMin: D ? +D.startMin.toFixed(3) : null, startMax: D ? +D.startMax.toFixed(3) : null, prepMs: +prepMs.toFixed(2), prepSlices, prepMaxSliceMs: +prepMaxSlice.toFixed(2), prepSyncMs: +prepSyncMs.toFixed(2), ready: !!D, drawMs: +drawMs.toFixed(3), maxBurnMs: +maxMs.toFixed(3), draws, mode: last.mode, sparks: alive, partsMs: Object.fromEntries(Object.entries(tm).map(([k, v]) => [k, k === "n" ? v : +(v / Math.max(1, tm.n)).toFixed(3)])) };
  }

  return { el, draw, prepare, destroy, info };
}
