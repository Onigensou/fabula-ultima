// The stepped first fall's void layer: each blink leaves nothing behind (2026-12-13).
//   node .../blink-residue.test.mjs                      asserts only
//   BLINK_PNG=<dir> [BLINK_BEFORE=1] node ...            also writes PNG stills (BEFORE = a ./fall-painter.before.js copy of HEAD's)
import zlib from "node:zlib";
import fs from "node:fs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const before = !!process.env.BLINK_BEFORE;
const { makeFallPainter, VOID_FRAME } = await import(before ? "./fall-painter.before.js" : "./fall-painter.js");
const BEATS = [10.4, 12.9, 14.4], WIN = 0.95;

const lit = (r) => {
  if (!r.cRect && !r.lRect) return { c: 0, l: 0 };
  const c = new Uint32Array(r.color), l = new Uint32Array(r.light);
  let nc = 0, nl = 0;
  for (const v of c) if (v >>> 24) nc++;
  for (const v of l) if (v & 0xffffff) nl++;
  return { c: nc, l: nl };
};
function png(file, W, H, r) {
  const c = new Uint32Array(r.color), l = new Uint32Array(r.light), px = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = c[i], lv = l[i];
    // premultiplied colour over black, light added
    px[i * 4] = Math.min(255, (v & 255) + (lv & 255)); px[i * 4 + 1] = Math.min(255, ((v >>> 8) & 255) + ((lv >>> 8) & 255));
    px[i * 4 + 2] = Math.min(255, ((v >>> 16) & 255) + ((lv >>> 16) & 255)); px[i * 4 + 3] = 255;
  }
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) px.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

const vp = makeFallPainter({ layer: "void", kind: "first", ...VOID_FRAME });
const rows = [];
BEATS.forEach((b, i) => {
  const next = BEATS[i + 1] ?? 18.4; // the last wait runs to crystal step 1 (18.419)
  for (const [tag, T] of [["p0.3", b + 0.3], ["p0.6", b + 0.6], ["p0.95", b + 0.95], ["p1.0", b + 1.0], ["p1.5", b + 1.5], ["mid", (b + next) / 2], ["pre", next - 0.05]]) {
    if (T >= next) continue; const quiet = T >= b + WIN, r = vp.draw({ T }), n = lit(r);
    rows.push({ tag: `b${i + 1}${tag}`, T: +T.toFixed(3), quiet, ...n });
    if (quiet && !before) ok(n.c === 0 && n.l === 0, `b${i + 1}${tag} T=${T.toFixed(2)}: nothing lit outside the blink windows (color ${n.c}, light ${n.l})`);
    if (process.env.BLINK_PNG) png(`${process.env.BLINK_PNG}/${before ? "before" : "after"}-b${i + 1}${tag}.png`, VOID_FRAME.W, VOID_FRAME.H, r);
  }
});
if (!before) {
  // the blinks themselves still draw (a beat's start, its middle)
  for (const b of BEATS) { ok(lit(vp.draw({ T: b + 0.05 })).c > 200, `blink at ${b} draws`); ok(lit(vp.draw({ T: b + 0.5 })).c > 100, `blink at ${b} still reads at +0.5`); }
  ok(lit(vp.draw({ T: 10.3 })).c === 0, "nothing before the first blip");
}
if (process.env.BLINK_PNG || process.env.BLINK_TABLE) console.log(JSON.stringify(rows));
console.log(`blink-residue (${before ? "BEFORE" : "AFTER"}): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
