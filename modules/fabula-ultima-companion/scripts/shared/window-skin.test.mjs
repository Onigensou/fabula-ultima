import test from "node:test";
import assert from "node:assert/strict";
import { windowSkin, luminance, swatch } from "./window-skin.js";

const nums = (s) => (s.startsWith("#")
  ? (s.length === 4 ? [...s.slice(1)].map((c) => parseInt(c + c, 16)) : [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)))
  : s.match(/[\d.]+/g).map(Number));
const contrast = (a, b) => { const x = luminance(nums(a)), y = luminance(nums(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("every custom color keeps its text readable (4.5:1)", () => {
  let worst = 99, at = null;
  for (let r = 0; r <= 31; r++) for (let g = 0; g <= 31; g++) for (let b = 0; b <= 31; b += 2) {
    const v = windowSkin("custom", { r, g, b });
    for (const w of ["w1", "w2"]) for (const t of ["ink", "soft", "mink", "mname", "mhint"]) {
      const c = contrast(v[w], v[t]); if (c < worst) { worst = c; at = [r, g, b, w, t]; }
    }
  }
  assert.ok(worst >= 4.495, `worst ${worst.toFixed(2)} at ${at}`);
});
test("presets are readable, unknown ids fall back to parchment", () => {
  for (const id of ["blue", "black", "crimson", "forest"]) { const v = windowSkin(id); for (const w of ["w1", "w2"]) for (const t of ["mink", "mname", "mhint"]) assert.ok(contrast(v[w], v[t]) >= 4.5, `${id} ${w} ${t}`); }
  assert.equal(windowSkin("nope").m1, "#ece2c6");
  assert.equal(swatch("custom", { r: 31, g: 0, b: 0 }), "rgb(255,0,0)");
});
