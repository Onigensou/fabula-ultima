// placeBy must tolerate a foreign unkeyed layer (a move's back layer) between a fire and its mesh: no re-insert, no sort dirty.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-placeby.test.mjs
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };

globalThis.Hooks = { on() { return 1; }, once() {}, off() {} };
class Pt { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y = x) { this.x = x; this.y = y; } }
class DO {
  constructor(name = "") { this.name = name; this.position = new Pt(); this.scale = new Pt(1, 1); this.visible = true; this.alpha = 1; this.parent = null; this.destroyed = false; this.children = []; this.sortDirty = false; this.inserts = 0; }
  addChild(...cs) { for (const c of cs) { c.parent?.removeChild(c); c.parent = this; this.children.push(c); this.inserts++; } return cs[0]; }
  addChildAt(c, i) { c.parent?.removeChild(c); c.parent = this; this.children.splice(i, 0, c); this.sortDirty = true; this.inserts++; return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  destroy() { this.destroyed = true; this.children = []; }
}
const tex = () => ({ baseTexture: { resource: { update() {} } } });
globalThis.PIXI = { Container: DO, Sprite: DO, Point: Pt, Texture: { fromBuffer: tex, from: tex }, SCALE_MODES: { NEAREST: 0 }, BLEND_MODES: { ADD: 1 }, ALPHA_MODES: { UNPACK: 0 }, WRAP_MODES: { REPEAT: 2 }, UPDATE_PRIORITY: { LOW: -25 },
  ColorMatrixFilter: class {}, Ticker: { shared: { add() {}, remove() {} } } };
globalThis.canvas = { ready: true, scene: { id: "s" }, stage: { scale: { x: 1 } }, primary: new DO("primary"), app: { renderer: { resolution: 1 } }, tokens: { placeables: [], get: () => null } };
globalThis.game = { modules: { get: () => null }, settings: { get: () => 60 }, time: { serverTime: Date.now() } };

const { placeBy } = (await import("./soul-fx-runtime.js")).__soulFxTest;
const keys = { elevation: 0, sortLayer: 700, sort: 5, zIndex: 0 };
const mk = (name) => Object.assign(new DO(name), keys);
const reset = (order) => { const p = canvas.primary; p.children = []; for (const c of order) { c.parent = p; p.children.push(c); } p.sortDirty = false; p.inserts = 0; };
const names = () => canvas.primary.children.map((c) => c.name).join(",");

// the move's back layer sits between the fire's back and the mesh: left alone
{ const mesh = mk("Token.A"), back = mk("fud-soul-fire:A"), foreign = new DO("oni-requiem-back");
  reset([back, foreign, mesh]); placeBy(back, mesh, 0);
  ok("foreign layer between back fire and mesh: no re-insert", canvas.primary.inserts === 0 && !canvas.primary.sortDirty && names() === "fud-soul-fire:A,oni-requiem-back,Token.A", names()); }
// two frames in a row stay quiet
{ const mesh = mk("Token.A"), back = mk("fud-soul-fire:A"), foreign = new DO("oni-requiem-back");
  reset([back, foreign, mesh]); placeBy(back, mesh, 0); placeBy(back, mesh, 0);
  ok("repeated frames: still no re-insert", canvas.primary.inserts === 0 && !canvas.primary.sortDirty); }
// front fire after the mesh with a foreign layer between
{ const mesh = mk("Token.A"), front = mk("fud-soul-fire:A"), foreign = new DO("oni-fx");
  reset([mesh, foreign, front]); placeBy(front, mesh, 1);
  ok("foreign layer between mesh and front fire: no re-insert", canvas.primary.inserts === 0 && names() === "Token.A,oni-fx,fud-soul-fire:A", names()); }
// another token mesh between: re-placed directly before its mesh
{ const mesh = mk("Token.A"), other = mk("Token.B"), back = mk("fud-soul-fire:A");
  reset([back, other, mesh]); placeBy(back, mesh, 0);
  ok("a token mesh in between still forces the re-place", names() === "Token.B,fud-soul-fire:A,Token.A", names()); }
// another fire between: re-placed
{ const mesh = mk("Token.A"), fireB = mk("fud-soul-fire:B"), back = mk("fud-soul-fire:A");
  reset([back, fireB, mesh]); placeBy(back, mesh, 0);
  ok("another fire in between still forces the re-place", names() === "fud-soul-fire:B,fud-soul-fire:A,Token.A", names()); }
// far away: re-placed; adjacent: untouched
{ const mesh = mk("Token.A"), back = mk("fud-soul-fire:A"), x = new DO("x");
  reset([mesh, x, back]); placeBy(back, mesh, 0);
  ok("fire on the wrong side of the mesh is moved before it", names() === "fud-soul-fire:A,Token.A,x", names());
  canvas.primary.inserts = 0; placeBy(back, mesh, 0);
  ok("adjacent: untouched", canvas.primary.inserts === 0); }

console.log(`soul-fx-placeby: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
