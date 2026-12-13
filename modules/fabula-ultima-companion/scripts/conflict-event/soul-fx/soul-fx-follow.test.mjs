// The fragment's fire rides the token while a Foundry move animation (the turn-start step) moves it, in bare Node.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-follow.test.mjs
// Flat: token.position moves, the document keeps its final x/y. 3D: the camera's drawnMap (fx/fy) moves instead.
import { makeSil, placeSil } from "./soul-fx-lib.js";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";
// ── stubs (as soul-fx-linger.test.mjs) ──
globalThis.Hooks = { on() { return 1; }, once() {}, off() {} };
globalThis.document ??= { createElement: () => ({ getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) }) };
class Pt { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y = x) { this.x = x; this.y = y; } }
class DO {
  constructor() { this.position = new Pt(); this.scale = new Pt(1, 1); this.anchor = new Pt(); this.visible = true; this.alpha = 1; this.parent = null; this.destroyed = false; this.children = []; }
  addChild(...cs) { for (const c of cs) { c.parent?.removeChild(c); c.parent = this; this.children.push(c); } return cs[0]; }
  addChildAt(c, i) { c.parent?.removeChild(c); c.parent = this; this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  destroy(o) { this.destroyed = true; if (o?.children) for (const c of [...this.children]) c.destroy(o); this.children = []; }
}
class Sprite extends DO { constructor(t) { super(); this.texture = t; } }
class TilingSprite extends Sprite { constructor(t, w, h) { super(t); this.width = w; this.height = h; this.tilePosition = new Pt(); this.rotation = 0; } }
class Texture { constructor(base, frame) { this.baseTexture = base ?? { resource: { update() {} } }; this.frame = frame ?? null; } static fromBuffer() { return new Texture(); } static from() { return new Texture(); } }
class Rectangle { constructor(x = 0, y = 0, width = 0, height = 0) { Object.assign(this, { x, y, width, height }); } }
globalThis.PIXI = {
  Container: DO, Sprite, TilingSprite, Point: Pt, Texture, Rectangle,
  SCALE_MODES: { NEAREST: 0 }, BLEND_MODES: { ADD: 1 }, ALPHA_MODES: { UNPACK: 0 }, WRAP_MODES: { REPEAT: 2 }, UPDATE_PRIORITY: { LOW: -25 },
  ColorMatrixFilter: class { constructor() { this.matrix = null; } }, Ticker: { shared: { add() {}, remove() {} } },
};
const placeables = [];
const primary = Object.assign(new DO(), { sortDirty: false, worldTransform: { applyInverse: (p) => new Pt(p.x, p.y) } });
globalThis.canvas = { ready: true, scene: { id: "scene" }, stage: { scale: { x: 1 } }, primary, app: { renderer: { resolution: 1 } },
  tokens: { placeables, get: (id) => placeables.find((t) => t.id === id) ?? null } };
globalThis.game = { modules: { get: () => null }, settings: { get: () => 60 }, time: { serverTime: Date.now() } };

// a stand-in fragment silhouette (soul-fx-linger.test.mjs's body)
function body() {
  const w = 64, h = 142, mask = new Uint8Array(w * h), pixels = new Uint32Array(w * h);
  const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const on = inE(x, y, 32, 26, 15, 16) || inE(x, y, 22, 9, 4, 9) || inE(x, y, 42, 9, 4, 9) || inE(x, y, 32, 72, 17, 30)
      || inE(x, y, 13, 70, 5, 22) || inE(x, y, 51, 70, 5, 22) || inE(x, y, 25, 115, 6, 26) || inE(x, y, 39, 115, 6, 26);
    if (on) { mask[y * w + x] = 1; pixels[y * w + x] = 0xff808080; }
  }
  return makeSil({ x: 0, y: 0, w, h, mask, pixels });
}
const SIL = body();
let uid = 0;
const id16 = (p) => (p + String(++uid).padStart(16, "0")).slice(-16);
function mkToken({ x, y, name }) {
  const id = id16("F"), actor = { id: id16("A"), name, system: { props: { current_hp: 50 } }, effects: [] };
  const mesh = Object.assign(new DO(), { filters: null, getBounds: () => ({ x, y, width: 64, height: 142 }) });
  const t = { id, name, destroyed: false, visible: true, alpha: 1, w: 64, h: 142, center: { x: x + 32, y: y + 71 }, mesh, actor, renderFlags: { set() {} },
    document: { id, x, y, width: 1, height: 1, actorLink: false, actorId: actor.id, texture: { scaleX: 1, scaleY: 1 }, flags: { [NS]: { soulFragment: true } } } };
  primary.addChild(mesh); placeables.push(t);
  return t;
}
function mkFire(tok) {
  const f = new T.FragmentFire(tok);
  f.assemble({ x0: 0, y0: 0, w: SIL.w, h: SIL.h, sil: SIL, geo: { x0: tok.document.x, y0: tok.document.y, w: SIL.w, h: SIL.h, flip: 1 } }, 1);
  T.fires.set(tok.id, f);
  return f;
}
const dropFire = (f) => { f.destroy(); T.fires.delete(f.id); };


const rt = await import("./soul-fx-runtime.js");
const T = rt.__soulFxTest;
let clockMs = 10000;
T.setClock(() => clockMs);
const near = (a, b) => Math.abs(a - b) < 1e-6;

// ---- flat ----
{
  const tok = mkToken({ x: 100, y: 200, name: "Frag S" });
  tok.position = { x: 100, y: 200 };
  const f = mkFire(tok);
  T.frame(true);
  const x0 = f.back.position.x, y0 = f.back.position.y;
  tok.position.x = 100 + 55; tok.position.y = 200 - 7;   // the step, mid-animation; document.x stays 100
  T.frame(true);
  ok("flat: fire follows the animated position (x)", near(f.back.position.x, x0 + 55), `${f.back.position.x} vs ${x0 + 55}`);
  ok("flat: fire follows the animated position (y)", near(f.front.position.y, y0 - 7));
  tok.position.x = 100; tok.position.y = 200;   // home again
  T.frame(true);
  ok("flat: and returns with it", near(f.back.position.x, x0) && near(f.back.position.y, y0));
}
// ---- a stub with no position keeps the old behaviour ----
{
  const tok = mkToken({ x: 300, y: 200, name: "Frag B" });
  const f = mkFire(tok);
  T.frame(true);
  ok("no position: no follow offset, nothing thrown", f.foot0 === null && Number.isFinite(f.back.position.x));
}
// ---- 3D ----
{
  const tok = mkToken({ x: 500, y: 200, name: "Frag 3" });
  const map = { fx: 532, fy: 342, bx: 800, by: 600, m: 2 };
  globalThis.__ONI_BATTLE_STAGE_3D__ = { drawnMap: () => map };
  const f = mkFire(tok);
  T.frame(true);
  const x0 = f.back.position.x, y0 = f.back.position.y;
  // the camera draws the token 3 world px right per 2D px moved (here: bx moves with fx, m = 2)
  map.fx += 40; map.bx += 80;
  T.frame(true);
  ok("3D: fire follows the camera's drawn spot", near(f.back.position.x, x0 + 80), `${f.back.position.x} vs ${x0 + 80}`);
  ok("3D: y unchanged", near(f.back.position.y, y0));
  delete globalThis.__ONI_BATTLE_STAGE_3D__;
}
console.log(`soul-fx-follow: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
