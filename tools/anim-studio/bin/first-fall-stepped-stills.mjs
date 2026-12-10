#!/usr/bin/env node
// Stills of the first-fall TRIAL's NES-style crystal steps (sealing-crystal/crystal-stepfade.js), offline: no browser,
// no Foundry. Renders the real crystal painter at each step (COMBO.firstLong.steps, 12 since v4; settled, not the pop
// frame), for both styles, on black, from the real show state (nidhogg-fall.js fallState with the trial on), and writes
//   <out>/stepped-luma.png    one panel per step, rows of 6, labelled 1..n, 2x
//   <out>/stepped-edges.png   the same for the "edges" style
//   <out>/reference-full.png  the normal first fall's crystal once it is fully in (solid, before the flash), 2x
// Usage: node tools/anim-studio/bin/first-fall-stepped-stills.mjs [--out <dir>] [--t <painter s, the pose>] [--pop]
//   --pop  also writes stepped-<style>-pop.png (each step's pop frame) for a check
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SC = pathToFileURL(resolve(ROOT, "modules/fabula-ultima-companion/scripts/sealing-crystal") + "/").href;
const { makeCrystalPainter, FRAME } = await import(SC + "crystal-painter.js");
const { fallState, COMBO } = await import(SC + "nidhogg-fall.js");

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", resolve(ROOT, "tools/anim-studio/captures/first-fall-stepped")));
const POSE_T = Number(arg("--t", "3"));
mkdirSync(OUT, { recursive: true });

// the crystal host's state from the show's (crystal-runtime.js step(): only these fields cross to the painter)
const stOf = (c) => {
  const st = { stage: 0, stageT: -1e9, hitT: null, deathT: null, floorClip: false, reveal: c.reveal ?? 1, opaque: c.opaque ?? 0, sweep: c.sweep ?? null, flameK: c.flameK ?? 1 };
  if (c.stepFade) st.stepFade = { step: c.stepFade.step, pop: c.stepFade.pop, style: c.stepFade.style };
  return st;
};
const P = makeCrystalPainter();
const frameAt = (T, trial) => {
  const c = fallState("first", T, trial).crystal;
  if (!c) return null;
  const o = P.draw({ t: POSE_T, st: stOf(c) });
  return { C: new Uint32Array(o.color).slice(), L: new Uint32Array(o.light).slice(), sf: c.stepFade ?? null };
};

// premultiplied colour over black + additive light -> rgb
const W = FRAME.W, H = FRAME.H;
function compose({ C, L }) {
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const c = C[i], l = L[i];
    rgb[i * 3] = Math.min(255, (c & 255) + (l & 255));
    rgb[i * 3 + 1] = Math.min(255, ((c >>> 8) & 255) + ((l >>> 8) & 255));
    rgb[i * 3 + 2] = Math.min(255, ((c >>> 16) & 255) + ((l >>> 16) & 255));
  }
  return rgb;
}
function extentOf(rgbs) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (const rgb of rgbs) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3; if (rgb[i] + rgb[i + 1] + rgb[i + 2] > 6) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const m = 8;
  return [Math.max(0, x0 - m), Math.max(0, y0 - m), Math.min(W - 1, x1 + m), Math.min(H - 1, y1 + m)];
}

// 3x5 digits
const DIG = { 0: ["111", "101", "101", "101", "111"], 1: ["010", "110", "010", "010", "111"], 2: ["111", "001", "111", "100", "111"], 3: ["111", "001", "111", "001", "111"], 4: ["101", "101", "111", "001", "001"], 5: ["111", "100", "111", "001", "111"], 6: ["111", "100", "111", "101", "111"], 7: ["111", "001", "010", "010", "010"], 8: ["111", "101", "111", "101", "111"], 9: ["111", "101", "111", "001", "111"] };
// panels in a grid of `cols` columns (rows as needed), each labelled (any number, drawn digit by digit)
function sheet(panels, crop, scale, labels, cols = panels.length) {
  const pw = crop[2] - crop[0] + 1, ph = crop[3] - crop[1] + 1, gap = 4, lab = labels ? 16 : 0;
  const nc = Math.min(cols, panels.length), nr = Math.ceil(panels.length / nc);
  const SW = (nc * pw + (nc - 1) * gap) * scale, SH = (nr * (ph + lab) + (nr - 1) * gap) * scale;
  const img = new Uint8Array(SW * SH * 3).fill(0);
  const put = (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= SW || y >= SH) return; const i = (y * SW + x) * 3; img[i] = r; img[i + 1] = g; img[i + 2] = b; };
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) put(x, y, 40, 40, 48);   // gaps
  panels.forEach((rgb, k) => {
    const ox = (k % nc) * (pw + gap), oy = Math.floor(k / nc) * (ph + lab + gap);
    for (let y = 0; y < ph + lab; y++) for (let x = 0; x < pw; x++) {
      const yy = y - lab, i = yy >= 0 ? ((crop[1] + yy) * W + crop[0] + x) * 3 : -1;
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) put((ox + x) * scale + sx, (oy + y) * scale + sy, i < 0 ? 0 : rgb[i], i < 0 ? 0 : rgb[i + 1], i < 0 ? 0 : rgb[i + 2]);
    }
    if (labels) {
      const txt = String(labels[k]), s = scale * 2, lx0 = (ox + Math.floor(pw / 2)) * scale - Math.floor((txt.length * 4 - 1) * s / 2), ly = (oy + 3) * scale;
      [...txt].forEach((ch, n) => { const g = DIG[ch], lx = lx0 + n * 4 * s; if (g) for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === "1") for (let yy = 0; yy < s; yy++) for (let xx = 0; xx < s; xx++) put(lx + c * s + xx, ly + r * s + yy, 220, 220, 220); });
    }
  });
  return { w: SW, h: SH, rgb: img };
}

// PNG (RGB, 8 bit)
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png({ w, h, rgb }) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// px = pixels with luma > 2, meanY / peakY (max) / p99Y in 8-bit luma (0..255) of those pixels
const stats = (rgb) => {
  const ys = [];
  for (let i = 0; i < W * H; i++) { const y = (77 * rgb[i * 3] + 150 * rgb[i * 3 + 1] + 29 * rgb[i * 3 + 2]) >> 8; if (y > 2) ys.push(y); }
  ys.sort((a, b) => a - b);
  const n = ys.length, s = ys.reduce((a, b) => a + b, 0);
  return { px: n, meanY: n ? +(s / n).toFixed(1) : 0, peakY: n ? ys[n - 1] : 0, p99Y: n ? ys[Math.floor(n * 0.99)] : 0 };
};

const steps = COMBO.firstLong.steps, labels = steps.map((_, i) => i + 1), COLS = 6;   // 12 steps since v4: two rows of 6
const ref = compose(frameAt(15.0, null));                 // the normal first fall, fully in (14.6 on), before its flash (17.2)
const crop = extentOf([ref]);
const report = { poseT: POSE_T, crop, reference: stats(ref) };
for (const style of ["luma", "edges"]) {
  const trial = { style };
  const settled = steps.map((s) => compose(frameAt(s + 0.1, trial)));
  writeFileSync(resolve(OUT, `stepped-${style}.png`), png(sheet(settled, crop, 2, labels, COLS)));
  report[style] = settled.map(stats);
  if (process.argv.includes("--pop")) {
    const pops = steps.map((s) => compose(frameAt(s + 0.001, trial)));
    writeFileSync(resolve(OUT, `stepped-${style}-pop.png`), png(sheet(pops, crop, 2, labels, COLS)));
  }
}
writeFileSync(resolve(OUT, "reference-full.png"), png(sheet([ref], crop, 2, null)));
console.log(JSON.stringify(report, null, 1));
console.log("wrote", OUT);
