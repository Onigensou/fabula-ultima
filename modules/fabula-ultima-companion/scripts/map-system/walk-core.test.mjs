// node walk-core.test.mjs
import assert from "node:assert/strict";
import "./walk-core.js";
const C = globalThis.__ONI_WALK_CORE__;
const W = (ax, ay, bx, by, more) => ({ ax, ay, bx, by, ...more });
const walk = (p, u, n, d, walls, o) => { for (let i = 0; i < n; i++) p = C.step(p, u, d, walls, o); return p; };
const unit = (deg) => ({ x: Math.cos(deg * Math.PI / 180), y: Math.sin(deg * Math.PI / 180) });
let n = 0; const test = (name, fn) => { fn(); n++; console.log("ok  " + name); };

test("open ground: exactly the distance asked", () => { const r = C.step({ x: 0, y: 0 }, { x: 1, y: 0 }, 5, []); assert.equal(r.x, 5); assert.equal(r.touched, false); });
test("head-on: stops a radius short and stays", () => { const r = walk({ x: 0, y: 0 }, { x: 1, y: 0 }, 60, 5, [W(100, -500, 100, 500)]); assert.ok(r.x > 95 && r.x <= 96.01, r.x); assert.ok(Math.abs(r.y) < 0.01); });
test("nearly head-on (a wall 5 degrees off straight): no creeping sideways", () => { const r = walk({ x: 0, y: 0 }, { x: 1, y: 0 }, 200, 4, [W(100 - 44, -500, 100 + 44, 500)]); assert.ok(Math.abs(r.y) < 3, r.y); });
test("45 degree wall: slides along it at cos 45 of the pace", () => { const w = [W(100, -100, 900, 700)]; const a = walk({ x: 0, y: 0 }, { x: 1, y: 0 }, 60, 5, w), b = walk(a, { x: 1, y: 0 }, 20, 5, w); assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - 100 * Math.SQRT1_2) < 2); });
test("diagonal into a straight wall: goes on along it", () => { const r = walk({ x: 0, y: 0 }, unit(-45), 60, 5, [W(-900, -50, 900, -50)]); assert.ok(r.x > 190 && r.y >= -46.1, JSON.stringify(r)); });
test("inner corner: stands still, no shaking", () => { const w = [W(100, -500, 100, 100), W(-500, 100, 100, 100)]; const a = walk({ x: 0, y: 0 }, unit(45), 100, 5, w), b = walk(a, unit(45), 50, 5, w); assert.ok(Math.hypot(b.x - a.x, b.y - a.y) < 0.05); });
test("closer than the radius at the start: never pushed, can walk off", () => { const w = [W(-500, 2, 500, 2)]; const s = C.step({ x: 0, y: 0 }, { x: 1, y: 0 }, 5, w); assert.ok(Math.abs(s.y) < 0.01 && s.x > 4.9); const off = walk({ x: 0, y: 0 }, { x: 0, y: -1 }, 10, 5, w); assert.ok(off.y < -49); });
test("one-way wall: open from its side, closed from the other", () => { const w = W(100, -500, 100, 500), L = { ...w, side: C.sideOf(0, 0, w) }, R = { ...w, side: C.sideOf(200, 0, w) }; assert.ok(walk({ x: 0, y: 0 }, { x: 1, y: 0 }, 60, 5, [L]).x > 290); assert.ok(walk({ x: 0, y: 0 }, { x: 1, y: 0 }, 60, 5, [R]).x < 97); });
test("corner caught by a few px: goes round it; a flat wall: does not", () => { const box = [W(100, -3, 100, 200), W(100, -3, 300, -3)], o = { offsets: [6, 12, 18], ahead: 40 }; const p = walk({ x: 0, y: 0 }, { x: 1, y: 0 }, 40, 5, box); const v = C.roundCorner(p, { x: 1, y: 0 }, box, o); assert.ok(v && v.y < 0, JSON.stringify([p, v])); assert.equal(C.roundCorner(p, { x: 1, y: 0 }, [W(100, -500, 100, 500)], o), null); });
test("map edge holds and is slid along", () => { const r = walk({ x: 50, y: 50 }, unit(-45), 50, 5, [], { bounds: { x0: 0, y0: 0, x1: 900, y1: 900 } }); assert.ok(r.y === 0 && r.x > 200); });
test("placed outside the map edge: never pulled, walks back in", () => { const o = { bounds: { x0: 0, y0: 0, x1: 900, y1: 900 } }; const s = C.step({ x: -80, y: 50 }, { x: 0, y: 1 }, 5, [], o); assert.equal(s.x, -80); assert.equal(s.y, 55); assert.equal(C.step({ x: -80, y: 50 }, { x: -1, y: 0 }, 5, [], o).x, -80); assert.equal(C.step({ x: -80, y: 50 }, { x: 1, y: 0 }, 5, [], o).x, -75); });
test("a long frame does not jump a wall", () => { assert.ok(C.step({ x: 0, y: 0 }, { x: 1, y: 0 }, 400, [W(100, -500, 100, 500)]).x < 97); });
test("2000 random walks among 60 walls: no wall is ever crossed, no step is longer than asked", () => {
  let seed = 9; const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let m = 0; m < 40; m++) { const walls = [...Array(60)].map(() => { const x = r() * 800, y = r() * 800, a = r() * 7, l = 20 + r() * 160; return W(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l); });
    for (let k = 0; k < 50; k++) { let p = { x: r() * 800, y: r() * 800 }; for (let s = 0; s < 40; s++) { const u = unit(r() < 0.5 ? Math.floor(r() * 8) * 45 : r() * 360), d = 1 + r() * 9; for (let h = 0; h < 5; h++) { const q = C.step(p, u, d, walls); assert.ok(q.moved <= d + 0.1, "too far " + q.moved + " of " + d); for (const w of walls) assert.ok(!C.crosses(p.x, p.y, q.x, q.y, w), "crossed"); p = q; } const c = C.settle(p, walls); for (const w of walls) assert.ok(!C.crosses(p.x, p.y, c.x, c.y, w), "settled across"); } } } });
console.log(n + " tests passed");
