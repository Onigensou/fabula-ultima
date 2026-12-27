// Bare-Node checks for the tutorial spotlight's pure rules (no DOM), and the Mistilteinn
// battle cards' spotlight table.
//   node scripts/system-tutorial/tutorial-spotlight.test.mjs
import assert from "node:assert/strict";
globalThis.Hooks ??= { once() {}, on() {}, off() {}, callAll() {} };
const { ringRect, spotlightFor, spotlightIds } = await import("./tutorial-spotlight.js");
const { CARDS, SPOTLIGHT } = await import("../conflict-event/events/free-the-carriage.js");

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok", name); };

t("ring pads the element on every side", () => {
  assert.deepEqual(ringRect({ left: 100, top: 50, right: 300, bottom: 90 }, 1920, 1080), { x: 94, y: 44, w: 212, h: 52 });
});
t("ring is clamped inside the screen (top-right clock)", () => {
  const r = ringRect({ left: 1500, top: 0, right: 1920, bottom: 40 }, 1920, 1080);
  assert.equal(r.y, 2); assert.equal(r.x + r.w, 1918);
});
t("a page's own spotlight wins over the card's", () => {
  assert.equal(spotlightFor("objective-clock", { text: "a" }), "objective-clock");
  assert.equal(spotlightFor("objective-clock", { text: "a", spotlight: "take-turn" }), "take-turn");
  assert.equal(spotlightFor("objective-clock", { text: "a", spotlight: null }), null);
  assert.equal(spotlightFor(undefined, { text: "a" }), null);
});
t("carriage cards: one spotlight entry per page, only known HUD ids", () => {
  assert.deepEqual(Object.keys(SPOTLIGHT).sort(), Object.keys(CARDS).sort());
  for (const [k, [, pages]] of Object.entries(CARDS)) assert.equal(SPOTLIGHT[k].length, pages.length, k);
  const known = spotlightIds();
  for (const id of Object.values(SPOTLIGHT).flat()) if (id) assert.ok(known.includes(id), id);
});
t("the objective card spotlights the objective clock", () => {
  assert.deepEqual(SPOTLIGHT.objective, ["objective-clock", "objective-clock"]);
});
console.log(`${n} passed`);
