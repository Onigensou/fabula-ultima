// A fragment a show hid and whose destruction is already recorded (soulDestroyedFired) stays hidden, with no reform flame (soul-fx-runtime.js).
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-doomed.test.mjs
import { createFrame, clearFrame, painterFor } from "../../battle-director/pixel-entrance/pixelfx/core/index.js";
import { makeSil, placeSil, makeSoulFlame } from "./soul-fx-lib.js";

const PERF = process.argv.includes("--perf");
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";

const hooks = new Map();
let hookCalls = 0, capture = false;   // only the runtime's own boot hooks are dispatched (other modules hook at import)
globalThis.Hooks = { on(n, fn) { hookCalls++; if (capture) { if (!hooks.has(n)) hooks.set(n, []); hooks.get(n).push(fn); } return hookCalls; }, once() {}, off() {} };
const fire = (n, ...a) => { for (const fn of hooks.get(n) ?? []) fn(...a); };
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
let tilingMade = 0;
class TilingSprite extends Sprite { constructor(t, w, h) { super(t); tilingMade++; this.width = w; this.height = h; this.tilePosition = new Pt(); this.rotation = 0; } }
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

const rt = await import("./soul-fx-runtime.js");
const IN = await import("./soul-fx-intake.js");
const T = rt.__soulFxTest;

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
function mkToken({ x, y, frag = true, name, hp = 50, w = 64, h = 142 }) {
  const id = id16(frag ? "F" : "N"), actor = { id: id16("A"), name, system: { props: { current_hp: hp } }, effects: [] };
  const mesh = Object.assign(new DO(), { filters: null, getBounds: () => ({ x, y, width: w, height: h }) });
  const t = { id, name, destroyed: false, visible: true, alpha: 1, w, h, center: { x: x + w / 2, y: y + h / 2 }, mesh, actor, renderFlags: { set() {} },
    document: { id, x, y, width: 1, height: 1, actorLink: false, actorId: actor.id, texture: { scaleX: 1, scaleY: 1 }, flags: frag ? { [NS]: { soulFragment: true } } : {} } };
  primary.addChild(mesh);
  placeables.push(t);
  return t;
}
function mkFire(tok) {
  const f = new T.FragmentFire(tok);
  f.assemble({ x0: 0, y0: 0, w: SIL.w, h: SIL.h, sil: SIL, geo: { x0: tok.document.x, y0: tok.document.y, w: SIL.w, h: SIL.h, flip: 1 } }, 1);
  T.fires.set(tok.id, f);
  return f;
}
const drawnAE = (toward, extra = {}) => ({ id: id16("E"), name: "Whatever It Is Called", disabled: false, origin: toward, parent: null, flags: { [NS]: { soulFx: { look: "drawn", ...extra } } } });
const addAE = (tok, ae) => { ae.parent = Object.assign(tok.actor, { documentName: "Actor" }); tok.actor.effects.push(ae); fire("createActiveEffect", ae); return ae; };
const delAE = (tok, ae) => { tok.actor.effects.splice(tok.actor.effects.indexOf(ae), 1); fire("deleteActiveEffect", ae); };

let clockMs = 10000;
T.setClock(() => clockMs);
const step = (ms) => { clockMs += ms; T.frame(true); };
const fnv = (a) => { let h = 2166136261; for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
const frameHash = (f) => [f.frames.back.color, f.frames.back.light, f.frames.front.color, f.frames.front.light].map(fnv).join(":");
const refFlame = makeSoulFlame(placeSil(SIL, -Math.round(SIL.w / 2), -SIL.h), { gpuGlow: true });
function refHash(tt, wind = 0) {
  refFlame.setWind(wind);
  const e = refFlame.extent, S = placeSil(SIL, -Math.round(SIL.w / 2), -SIL.h), w = e.x1 - e.x0, h = e.y1 - e.y0;
  const b = createFrame(w, h, S.x + e.x0, S.y + e.y0), fr = createFrame(w, h, S.x + e.x0, S.y + e.y0);
  refFlame.drawBack(painterFor(clearFrame(b)), tt, () => 0, 1, 0); refFlame.draw(painterFor(clearFrame(fr)), tt, () => 0, 1, 0, 1);
  refFlame.setWind(0);
  return [b.color, b.light, fr.color, fr.light].map(fnv).join(":");
}
const slotTT = () => (Math.floor(((clockMs / 1000) % 2) * 30) % 60) / 30;

const _warn = console.warn; console.warn = () => {};
capture = true;
try { rt.initSoulFx(); } catch (e) { console.warn = _warn; ok("initSoulFx boots under stubs", false, e.stack); }
console.warn = _warn;
capture = false;
const hooksAfterInit = hookCalls;
ok("AE hooks registered", ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect", "updateActor"].every((n) => hooks.has(n)));

const mark = (tok, fired) => { tok.actor.effects.push({ id: id16("M"), name: "Soul Fragment", disabled: false, flags: { [NS]: fired ? { soulDestroyedFired: true } : {} } }); };
const alphaOf = (t) => t.mesh.alpha;
const kOf = (f) => f.back.alpha; void kOf;

// 1: a show hold (suppressed + hideMesh), then the destroyed flag lands, then the hold is handed back: stays hidden, k = 0
{ const tok = mkToken({ x: 0, y: 0, name: "Doomed" }), f = mkFire(tok);
  step(100);
  const restore = rt.suppressFragmentFire(tok.id, { hideMesh: true });
  step(100);
  ok("held by a show: mesh hidden", alphaOf(tok) === 0 && f.override?.suppressed === true);
  mark(tok, true);
  step(50);
  ok("flag seen while hidden: doomedNow", f.doomedNow === true && rt.isHeld?.(tok.id) !== false);
  restore.hideMesh(false);   // the show's reform beat: shows the mesh
  step(100);
  ok("reform beat on a doomed token: mesh alpha stays 0", alphaOf(tok) === 0, String(alphaOf(tok)));
  restore();
  step(100);
  ok("hold released: still hidden while doomed (no reappear)", alphaOf(tok) === 0, String(alphaOf(tok)));
  clockMs += 10500; T.frame(true);
  ok("bounded: after 10 s the latch lets go", f.doomedNow === false && alphaOf(tok) !== 0, String(alphaOf(tok)));
}
// 2: no flag (a real survivor): the reform beat shows the mesh as before
{ const tok = mkToken({ x: 0, y: 0, name: "Survivor" }), f = mkFire(tok);
  step(100);
  const restore = rt.suppressFragmentFire(tok.id, { hideMesh: true });
  step(100); mark(tok, false); restore.hideMesh(false); step(100);
  ok("no destroyed flag: reform beat shows the mesh", alphaOf(tok) !== 0 && !f.doomedNow, String(alphaOf(tok)));
  restore();
}
// 3: flag but nothing hid it (not an override): never hidden by the latch
{ const tok = mkToken({ x: 0, y: 0, name: "Plain" }), f = mkFire(tok);
  mark(tok, true); step(100);
  ok("flag alone does not hide a visible fragment", !f.doomedNow && alphaOf(tok) !== 0, String(alphaOf(tok)));
}

console.log(`soul-fx-doomed: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
