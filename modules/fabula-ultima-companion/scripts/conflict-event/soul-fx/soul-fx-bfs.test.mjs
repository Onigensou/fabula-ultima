// bfsFrom: the two-pass chamfer must equal the old label-correcting queue (kept here as the oracle) exactly.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-bfs.test.mjs
import { makeSil, bfsFrom } from "./soul-fx-lib.js";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };

const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [-1, 1, 1.41], [1, -1, 1.41], [-1, -1, 1.41]];
function oldBfs(sil, seeds) {
  const g = new Float32Array(sil.w * sil.h).fill(1e9), q = [];
  for (const [x, y] of seeds) if (sil.in(x, y) && g[y * sil.w + x] > 0) { g[y * sil.w + x] = 0; q.push(x, y); }
  for (let h = 0; h < q.length; h += 2) {
    const x = q[h], y = q[h + 1], v = g[y * sil.w + x];
    for (const [dx, dy, c] of N8) {
      const X = x + dx, Y = y + dy;
      if (!sil.in(X, Y) || g[Y * sil.w + X] <= v + c) continue;
      g[Y * sil.w + X] = v + c; q.push(X, Y);
    }
  }
  return g;
}

let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mk = (w, h, f) => { const mask = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = f(x, y) ? 1 : 0; return makeSil({ x: 0, y: 0, w, h, mask }); };
const ell = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const body = () => mk(64, 142, (x, y) => ell(x, y, 32, 26, 15, 16) || ell(x, y, 22, 9, 4, 9) || ell(x, y, 42, 9, 4, 9) || ell(x, y, 32, 72, 17, 30)
  || ell(x, y, 13, 70, 5, 22) || ell(x, y, 51, 70, 5, 22) || ell(x, y, 25, 115, 6, 26) || ell(x, y, 39, 115, 6, 26));
const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
const pickSeeds = (S, n) => { const s = []; for (let i = 0; i < n; i++) s.push([Math.floor(rnd() * S.w), Math.floor(rnd() * S.h)]); return s; };

const shapes = {
  body: body(),
  ring: mk(60, 60, (x, y) => { const d = Math.hypot(x - 30, y - 30); return d <= 26 && d >= 17; }),
  // a ring with a gap and a thin bridge: the geodesic path goes all the way round
  cring: mk(60, 60, (x, y) => { const d = Math.hypot(x - 30, y - 30); return d <= 26 && d >= 22 && !(x > 30 && Math.abs(y - 30) < 3); }),
  spiral: mk(70, 70, (x, y) => { const dx = x - 35, dy = y - 35, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx); return r < 33 && ((r - a * 2.5 / 1) % 15 + 15) % 15 < 8; }),
  comb: mk(50, 50, (x, y) => y > 40 || x % 6 < 3),
  rect: mk(40, 30, () => true),
  empty: mk(10, 10, () => false),
};
for (let k = 0; k < 8; k++) {
  const w = 20 + Math.floor(rnd() * 60), h = 20 + Math.floor(rnd() * 80), p = 0.45 + rnd() * 0.25;
  const noise = new Uint8Array(w * h).map(() => (rnd() < p ? 1 : 0));
  // blob = a few overlapping random ellipses; speckle = pure noise
  const cs = Array.from({ length: 5 }, () => [rnd() * w, rnd() * h, 4 + rnd() * 14, 4 + rnd() * 14]);
  shapes[`blob${k}`] = mk(w, h, (x, y) => cs.some(([cx, cy, rx, ry]) => ell(x, y, cx, cy, rx, ry)));
  shapes[`speckle${k}`] = mk(w, h, (x, y) => noise[y * w + x] === 1);
}
let total = 0;
for (const [name, S] of Object.entries(shapes)) {
  for (const n of [1, 3, 12]) {
    const sd = pickSeeds(S, n);
    ok(`${name} seeds x${n}`, same(bfsFrom(S, sd), oldBfs(S, sd)));
    total++;
  }
  // seeds on the body itself, and off the sheet
  const on = []; for (let y = 0; y < S.h; y += 7) for (let x = 0; x < S.w; x += 5) if (S.in(x, y)) on.push([x, y]);
  ok(`${name} body seeds`, same(bfsFrom(S, on), oldBfs(S, on.concat([[-3, -3], [S.w + 4, 2]]))));
}
ok("no seeds", same(bfsFrom(shapes.rect, []), oldBfs(shapes.rect, [])));
console.log(`checked ${total} random-seed cases over ${Object.keys(shapes).length} masks`);

// timing: a 4-fragment build runs bfsFrom ~3x per fragment on a ~64x142 body
{
  const S = shapes.body, seedsA = [[32, 40]], seedsB = [[32, 40], ...Array.from({ length: 12 }, (_, i) => [10 + i * 4, 20 + i * 9])];
  const run = (fn) => { const t = performance.now(); for (let r = 0; r < 12; r++) { fn(S, seedsA); fn(S, seedsB); fn(S, seedsB); } return performance.now() - t; };
  run(oldBfs); run(bfsFrom);
  const o = run(oldBfs), n = run(bfsFrom);
  console.log(`timing (4 fragments x 3 calls, body mask): old ${o.toFixed(1)} ms, new ${n.toFixed(1)} ms`);
}
console.log(`soul-fx-bfs: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
