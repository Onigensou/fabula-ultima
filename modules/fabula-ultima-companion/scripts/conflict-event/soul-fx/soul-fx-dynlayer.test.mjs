// D1: a DynLayer (the runtime's tight growing frame for one effect layer) that was destroyed must not throw when a queued
// draw reaches it afterwards ("Cannot set properties of null (setting 'ox')"): draw() rebuilds its frame, destroy() resets cap.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-dynlayer.test.mjs
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };

globalThis.Hooks = { on() { return 1; }, once() {}, off() {} };
globalThis.document ??= { createElement: () => ({ getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) }) };
class Pt { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y = x) { this.x = x; this.y = y; } }
class DO {
  constructor() { this.position = new Pt(); this.scale = new Pt(1, 1); this.anchor = new Pt(); this.visible = true; this.alpha = 1; this.parent = null; this.destroyed = false; this.children = []; }
  addChild(...cs) { for (const c of cs) { c.parent?.removeChild(c); c.parent = this; this.children.push(c); } return cs[0]; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  destroy() { this.destroyed = true; this.children = []; }
}
class Sprite extends DO { constructor(t) { super(); this.texture = t; } }
const tex = () => ({ baseTexture: { resource: { update() {} } } });
globalThis.PIXI = {
  Container: DO, Sprite, Point: Pt, Texture: { fromBuffer: tex, from: tex },
  SCALE_MODES: { NEAREST: 0 }, BLEND_MODES: { ADD: 1 }, ALPHA_MODES: { UNPACK: 0 }, WRAP_MODES: { REPEAT: 2 }, UPDATE_PRIORITY: { LOW: -25 },
  ColorMatrixFilter: class { constructor() { this.matrix = null; } }, Ticker: { shared: { add() {}, remove() {} } },
};
globalThis.canvas = { ready: true, scene: { id: "scene" }, stage: { scale: { x: 1 } }, primary: new DO(), app: { renderer: { resolution: 1 } }, tokens: { placeables: [], get: () => null } };
globalThis.game = { modules: { get: () => null }, settings: { get: () => 60 }, time: { serverTime: Date.now() } };

const { DynLayer } = (await import("./soul-fx-runtime.js")).__soulFxTest;
const box = (n) => ({ x0: 0, y0: 0, x1: n, y1: n });
const parent = new DO();
const L = new DynLayer(parent);
let painted = 0;
L.draw(box(40), () => painted++);
ok("first draw builds a frame and paints", L.frame && L.sp && painted === 1);
ok("both sprites are in the parent", parent.children.length === 2);

L.destroy();
ok("destroy drops frame + sprites", L.frame === null && L.sp === null);
ok("destroy resets cap (D1)", L.cap[0] === 0 && L.cap[1] === 0, JSON.stringify(L.cap));
ok("destroy removes the sprites from the parent", parent.children.length === 0);

let threw = null;
try { L.draw(box(20), () => painted++); } catch (e) { threw = e; }   // a smaller box than the old cap: used to hit frame === null
ok("a draw after destroy does not throw (smaller box than the old cap)", !threw, String(threw));
ok("... and rebuilds a frame, sprites and paints", L.frame && L.sp && painted === 2 && parent.children.length === 2);

L.destroy();
let threw2 = null;
try { L.hide(); L.draw(null, () => {}); } catch (e) { threw2 = e; }
ok("hide / draw(null) after destroy is null-safe", !threw2, String(threw2));
L.destroy();
ok("destroy twice is fine", L.frame === null && L.cap[0] === 0);

console.log(`soul-fx-dynlayer: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
