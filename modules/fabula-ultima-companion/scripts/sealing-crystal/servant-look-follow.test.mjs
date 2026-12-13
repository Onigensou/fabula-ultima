// The servant look fire rides the token while a Foundry move animation (the turn-start step) moves it (2026-12-13).
//   node modules/fabula-ultima-companion/scripts/sealing-crystal/servant-look-follow.test.mjs
// meshGeometry(tok) is read EVERY frame (mesh.getBounds), drawn() reads the live drawnMap: no build-time foot to go stale.
// tear-down destroys the views; no ticker while nobody wears the look.
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";

// ── stubs (as oath-fragment-fire.test.mjs) ──
const hooks = {};
globalThis.Hooks = { on(n, fn) { (hooks[n] ??= []).push(fn); return 1; }, once() {}, off() {}, callAll() {} };
const fire = (n, ...a) => { for (const fn of hooks[n] ?? []) fn(...a); };
class Pt { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y = x) { this.x = x; this.y = y; } }
class DO {
  constructor() { this.position = new Pt(); this.scale = new Pt(1, 1); this.anchor = new Pt(); this.visible = true; this.alpha = 1; this.parent = null; this.children = []; this.destroyed = false; }
  addChild(...cs) { for (const c of cs) { c.parent?.removeChild?.(c); c.parent = this; this.children.push(c); } return cs[0]; }
  addChildAt(c, i) { c.parent?.removeChild?.(c); c.parent = this; this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  destroy(o) { this.destroyed = true; if (o?.children) for (const c of [...this.children]) c.destroy?.(o); this.children = []; }
}
class Texture { constructor() { this.baseTexture = { resource: { update() {} } }; } static fromBuffer() { return new Texture(); } static from() { return new Texture(); } destroy() {} }
class Sprite extends DO { constructor(t) { super(); this.texture = t; this.tint = 0xffffff; this.width = 1; this.height = 1; } }
class CMF { constructor() { this.matrix = null; } }
globalThis.PIXI = new Proxy({ Container: DO, Sprite, Point: Pt, Texture, SCALE_MODES: { NEAREST: 0 }, BLEND_MODES: { ADD: 1 }, ALPHA_MODES: { UNPACK: 0 }, UPDATE_PRIORITY: { LOW: -25 },
  Ticker: { shared: { add() {}, remove() {} } }, ColorMatrixFilter: CMF }, { get: (t, k) => (k in t ? t[k] : class {}) });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext() {
  return { translate() {}, scale() {}, drawImage() {}, putImageData() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => { const d = new Uint8ClampedArray(w * h * 4); for (let yy = 4; yy < h; yy++) for (let xx = 8; xx < w - 8; xx++) { const i = (yy * w + xx) * 4; d[i] = 120; d[i + 1] = 90; d[i + 2] = 60; d[i + 3] = 255; } return { data: d }; } };
} }), body: { appendChild() {} } };
const primary = Object.assign(new DO(), { worldTransform: { applyInverse: (p) => new Pt(p.x, p.y) } });
const ticks = new Map();
let binds = 0;
const placeables = [];
globalThis.canvas = { ready: true, scene: { id: "scene", flags: {} }, stage: { scale: { x: 1 }, worldTransform: { apply: (p) => p, applyInverse: (p) => p } }, primary,
  app: { renderer: { resolution: 1, texture: { bind: () => { binds++; } } }, ticker: { add: (fn, ctx, pri) => ticks.set(fn, pri), remove: (fn) => ticks.delete(fn) } },
  tokens: { placeables, get: (id) => placeables.find((t) => t.id === id) ?? null } };
globalThis.game = { settings: { get: () => null }, user: { isGM: true }, modules: { get: () => null }, time: { serverTime: Date.now() } };
globalThis.foundry = { utils: { randomID: () => "x" } };

const servantAe = () => ({ disabled: false, flags: { [NS]: { noxServant: true } } });
function hero(id, name, x) {
  const mesh = { destroyed: false, tint: 0xffffff, alpha: 1, filters: null, visible: true, width: 40, height: 72, scale: { x: 1 }, elevation: 0, sortLayer: 0, sort: 0, zIndex: 0,
    texture: { baseTexture: { resource: { source: { naturalWidth: 40, naturalHeight: 72, src: `${name}.png` } } } }, getBounds: () => ({ x, y: 100, width: 40, height: 72 }) };
  primary.children.push(mesh);
  const flags = [];
  return { id, name, destroyed: false, visible: true, alpha: 1, mesh, center: { x: x + 20, y: 136 }, w: 40, h: 72, refreshes: flags, renderFlags: { set: (o) => flags.push(o) },
    actor: { name, type: "character", hasPlayerOwner: true, flags: {}, system: { props: { current_hp: 50, npc_rank: "" } }, effects: { contents: [servantAe()] } },
    document: { id, flags: {}, texture: { tint: 0xffffff, src: `${name}.png` }, alpha: 1, hidden: false } };
}
const H4 = [hero("hHina000000000001", "Hina", 0), hero("hKeren00000000002", "Keren", 60), hero("hBlanche000000003", "Blanche", 120), hero("hZarg000000000004", "Zarg", 180)];
const coreState = { phase: "active", permanent: false, ascended: false };
const coreActor = { name: "Crystal", type: "character", hasPlayerOwner: false, flags: {}, system: { props: { current_hp: 900 } }, effects: { contents: [{ flags: { [NS]: { bossCycleState: coreState } } }] } };
const core = { id: "core", name: "Crystal", destroyed: false, actor: coreActor, document: { id: "core", flags: { [NS]: { bossCycleCore: true } } } };
placeables.push(...H4, core);

// shows: the Oath / Ascension handles the owner reads
const oathShows = new Set(), ascShows = new Set();
const mkShow = () => { const s = {}; s.done = new Promise((r) => { s.end = r; }); return s; };
globalThis.__FU_NIDHOGG_OATH__ = { shows: () => [...oathShows] };
globalThis.__FU_NIDHOGG_ASCENSION__ = { shows: () => [...ascShows] };

const rt = await import("../conflict-event/soul-fx/soul-fx-runtime.js");
let workersMade = 0;
rt.__soulFxTest.setBakeWorkerFactory(() => { workersMade++; throw new Error("no Worker in this test"); });
const OF = await import("./oath-fragment-fire.js");
const LS = await import("../shared/servant-look-state.js");
const SL = await import("./servant-look.js");
const T = SL.__servantLookTest;
T.setIdle((fn) => fn());
SL.initServantLook();
await new Promise((r) => setTimeout(r, 5)); T.reset();   // init on a ready canvas opens the snap window: start from no state
globalThis.__FU_PARTICLE_FLAME__.set("both");

let now = performance.now() + 1000;
const run = (s) => { for (let i = 0; i < Math.round(s * 60); i++) { now += 1000 / 60; T.tick(now); } };
const settle = () => new Promise((r) => setTimeout(r, 5));
const GREEN = 0xa6ff9c, LIFT = rt.liftMatrix(0);
const sameMat = (a, b) => !!a && a.length === 20 && a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const lookOn = (t) => t.mesh.tint === GREEN && Math.abs(t.mesh.alpha - 0.9) < 1e-9 && sameMat(LS.lookOf(t.id)?.matrix20, LIFT) && LS.lookOf(t.id)?.k === 1;
const loopOf = () => ({ slots: Array.from({ length: 60 }, () => [new Uint32Array([0, 0]), new Uint32Array([0, 0]), new Uint32Array([0, 0]), new Uint32Array([0, 0])]),
  frame: { w: 8, h: 8, ox: -4, oy: -8 }, hz: 30, N: 60, light: false, flight: false, sil: { x: -16, y: -68, w: 32, h: 68, pixels: null }, cap: { W: 40, H: 72, x0: 4, y0: 4, flip: 1, D: 1 }, bytes: 0 });
const readyLoops = () => { for (const h of H4) OF.__oathFireTest.loops.set(h.id, { id: h.id, name: h.name, key: "k", state: "ready", loop: loopOf(), from: "prepare" }); };

ok("init: ticker priority set only when needed (none yet)", ticks.size === 0);

// ── 1. off before the Oath; falling + permanent stays off ──
T.derive();
ok("1 no state: nobody", T.heroes.size === 0 && ticks.size === 0);
Object.assign(coreState, { phase: "falling", permanent: true });
T.derive();
ok("1 falling + permanent: nobody", T.heroes.size === 0 && H4.every((h) => h.mesh.tint === 0xffffff && !LS.lookOf(h.id)));

// ── 2. down mid-show: blocked; the show ends -> ramp in 0.8 s ──
readyLoops();
const oath = mkShow(); oathShows.add(oath);
coreState.phase = "down";
T.derive();
ok("2 down while this client's Oath runs: nobody", T.heroes.size === 0);
oathShows.delete(oath); oath.end();
await settle(); await settle();
ok("2 show ended: the four ramp in (k 0)", T.heroes.size === 4 && [...T.heroes.values()].every((H) => H.k === 0 && H.target === 1));

// ── follow ──
const tok = H4[0], HH = T.heroes.get(tok.id);
let off = { x: 0, y: 0 };
tok.mesh.getBounds = () => ({ x: 0 + off.x, y: 100 + off.y, width: 40, height: 72 });
run(0.1);
const x0 = HH.view.front.position.x, y0 = HH.view.front.position.y;
const near = (a, b) => Math.abs(a - b) < 1e-6;
ok("fire built and shown", HH.fire === "ready" && HH.shown);
// flat: the step out (mid animation), and home
off = { x: 55, y: -7 }; run(1 / 60);
ok("flat: fire follows the step (x,y, back and front)", near(HH.view.front.position.x, x0 + 55) && near(HH.view.front.position.y, y0 - 7) && near(HH.view.back.position.x, x0 + 55));
off = { x: 0, y: 0 }; run(1 / 60);
ok("flat: and comes home with it", near(HH.view.front.position.x, x0) && near(HH.view.front.position.y, y0));
// 3D: drawnMap fx/fy live, mesh bounds unchanged (2D spot); the drawn spot moves with bx
const map = { fx: 20, fy: 172, bx: 500, by: 400, m: 2 };
globalThis.__ONI_BATTLE_STAGE_3D__ = { drawnMap: () => map };
run(1 / 60);
const x3 = HH.view.front.position.x, y3 = HH.view.front.position.y;
map.fx += 30; map.bx += 60; map.by -= 10; off = { x: 30, y: 0 };   // the 2D spot (bounds + fx) and the drawn spot (bx) move together
run(1 / 60);
ok("3D: fire follows the drawn map", near(HH.view.front.position.x, x3 + 60) && near(HH.view.front.position.y, y3 - 10), `${HH.view.front.position.x} vs ${x3 + 60}`);
delete globalThis.__ONI_BATTLE_STAGE_3D__;
// a stub token without position: nothing thrown, still placed
tok.position = undefined; off = { x: 0, y: 0 };
let threw = false; try { run(0.05); } catch { threw = true; }
ok("stub without token.position: no throw, fire still placed", !threw && Number.isFinite(HH.view.front.position.x));
T.tearDown();
console.log(`servant-look-follow: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
