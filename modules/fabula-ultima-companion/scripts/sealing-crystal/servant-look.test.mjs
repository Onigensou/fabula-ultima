// The servant look's owner (servant-look.js, 2026-12-13) on PIXI / canvas stubs, frame by frame.
//   node modules/fabula-ultima-companion/scripts/sealing-crystal/servant-look.test.mjs
// Covers: off until the Oath's state + show allow it; ramp in after the show; the hold (refresh re-filled the same
// call, a foreign tint left alone, the lift put back); the fire views + lights, no request while a loop is ready;
// ascended / a show starting / core HP 0 / one AE gone -> ramp out, doc tint + alpha back, lift off; the sweep-back;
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
ok("2 ticker at LOW + 1", ticks.size === 1 && [...ticks.values()][0] === -24);
run(0.4);
const mid = [...T.heroes.values()][0].k;
ok("2 mid-ramp: k between 0 and 1, tint between", mid > 0.2 && mid < 0.8 && H4[0].mesh.tint !== 0xffffff && H4[0].mesh.tint !== GREEN, `${mid}`);
run(0.5);
ok("2 after 0.8 s: the full look on all four", H4.every(lookOn), H4.map((h) => h.mesh.tint.toString(16)).join());
ok("2 the lift filter on the mesh, at liftMatrix(0)", H4.every((h) => h.mesh.filters?.length === 1 && sameMat(h.mesh.filters[0].matrix, LIFT)));

// ── 3. the fire: views built + primed, placed round the mesh, 6 lights; no request while ready ──
const Hh = T.heroes.get(H4[0].id);
ok("3 view built and primed (bound before the first set)", Hh.fire === "ready" && Hh.view?.primed === true && binds > 0);
ok("3 back just before the mesh, front just after", primary.children.indexOf(Hh.view.back) === primary.children.indexOf(H4[0].mesh) - 1 && primary.children.indexOf(Hh.view.front) === primary.children.indexOf(H4[0].mesh) + 1);
ok("3 name prefix fud-soul-fire:", Hh.view.back.name.startsWith("fud-soul-fire:servant:Hina"));
ok("3 six soft lights (1 back, 5 front), some lit", Hh.glowSp?.length === 6 && Hh.view.back.children.includes(Hh.glowSp[0]) && Hh.glowSp.some((s) => s.visible));
ok("3 view visible at alpha 1", Hh.view.front.visible && Math.abs(Hh.view.front.alpha - 1) < 1e-9);
const entBefore = OF.__oathFireTest.loops.get(H4[1].id);
T.derive(); await settle(); await settle();
ok("3 no request while the loops are ready", workersMade === 0 && OF.__oathFireTest.loops.get(H4[1].id) === entBefore);
// the mesh hidden by a move's clone (alpha 0): the fire at home goes out; a hurt copy standing in keeps it
H4[0].mesh.alpha = 0; run(1 / 60);
ok("3 mesh at alpha 0: fire hidden, alpha 0 left alone", !Hh.view.front.visible && H4[0].mesh.alpha === 0);
LS.noteStandIn(H4[0].id, 500); run(1 / 60);
ok("3 hurt copy standing in: fire burns", Hh.view.front.visible);
H4[0].mesh.alpha = 1; run(1 / 60);
ok("3 alpha back to Foundry's base: filled in to 0.9", Math.abs(H4[0].mesh.alpha - 0.9) < 1e-9);

// ── 4. the hold ──
H4[1].mesh.tint = 0xffffff; H4[1].mesh.alpha = 1;
fire("refreshToken", H4[1]);
ok("4 a Foundry refresh is re-filled in the same call", H4[1].mesh.tint === GREEN && Math.abs(H4[1].mesh.alpha - 0.9) < 1e-9);
H4[2].mesh.tint = 0xff4040; run(0.1);
ok("4 a foreign tint is left alone", H4[2].mesh.tint === 0xff4040);
H4[2].mesh.tint = 0xffffff; run(1 / 60);
ok("4 back to the doc tint: filled in again", H4[2].mesh.tint === GREEN);
const tm = { filterId: "tm" }; H4[3].mesh.filters = [tm]; run(1 / 60);
ok("4 TokenMagic rebuilt the array: the lift is put back after it", H4[3].mesh.filters.length === 2 && H4[3].mesh.filters[0] === tm);
H4[3].mesh.filters = null;
const old = H4[3].mesh; H4[3].mesh = { ...old, filters: null, tint: 0xffffff, alpha: 1 }; primary.children[primary.children.indexOf(old)] = H4[3].mesh;
fire("drawToken", H4[3]);
ok("4 a redraw (new mesh): look + lift on the new mesh at once", H4[3].mesh.tint === GREEN && H4[3].mesh.filters?.length === 1);

// ── 5. one hero's AE removed: only that hero ramps out ──
H4[3].actor.effects.contents = [];
T.derive(); run(0.5);
ok("5 the AE gone: that hero is plain, the others keep it", !T.heroes.has(H4[3].id) && H4[3].mesh.tint === 0xffffff && Math.abs(H4[3].mesh.alpha - 1) < 1e-9 && !H4[3].mesh.filters && !LS.lookOf(H4[3].id)
  && H4.slice(0, 3).every(lookOn));
H4[3].actor.effects.contents = [servantAe()];
T.derive(); run(0.9);
ok("5 the AE back: ramps in again", lookOn(H4[3]));

// ── 6. ascended: 0.4 s out, doc tint / alpha back, lift off, views gone; the sweep-back ──
const views = [...T.heroes.values()].map((H) => H.view);
coreState.ascended = true;
T.derive();
ok("6 ascended: all four ramping out", [...T.heroes.values()].every((H) => H.target === 0));
run(0.45);
ok("6 after 0.4 s: plain (doc tint, alpha 1, no lift, no registry)", T.heroes.size === 0 && H4.every((h) => h.mesh.tint === 0xffffff && Math.abs(h.mesh.alpha - 1) < 1e-9 && !h.mesh.filters && !LS.lookOf(h.id)));
ok("6 views destroyed and off the primary", views.every((v) => v.back.destroyed && v.front.destroyed && !primary.children.includes(v.back)));
ok("6 a 3 s sweep watch per hero, ticker still on for it", T.sweeps.size === 4 && ticks.size === 1);
H4[0].mesh.tint = GREEN; run(1 / 60);
ok("6 a zero-tick restore of the green after the clear is swept back", H4[0].mesh.tint === 0xffffff);
run(3.1);
ok("6 after 3 s: no sweeps, no ticker (no per-frame work)", T.sweeps.size === 0 && ticks.size === 0);

// ── 7. snap on canvasReady; an Ascension show starting is seen the same frame ──
coreState.ascended = false;
fire("canvasReady"); await settle(); await settle();
ok("7 canvasReady with the state on: the look snaps on (no ramp)", H4.every(lookOn));
const asc = mkShow(); ascShows.add(asc);
run(1 / 60);
ok("7 an Ascension show starts: ramping out from that frame", [...T.heroes.values()].every((H) => H.target === 0));
run(0.45);
ok("7 out after 0.4 s", T.heroes.size === 0 && H4.every((h) => h.mesh.tint === 0xffffff));
ascShows.delete(asc); asc.end(); await settle(); await settle();
ok("7 the show over (not ascended in this rig): back on", T.heroes.size === 4);
run(0.9);

// ── 8. a win: core HP 0 -> out ──
coreActor.system.props.current_hp = 0;
T.derive(); run(0.45);
ok("8 core HP 0: the look goes", T.heroes.size === 0 && H4.every((h) => h.mesh.tint === 0xffffff && !h.mesh.filters));
coreActor.system.props.current_hp = 900;
run(3.1);

// ── 9. a missing loop is requested (spread), only for that hero ──
OF.__oathFireTest.loops.delete(H4[2].id);
T.derive({ snap: true }); await settle(); await new Promise((r) => setTimeout(r, 80));
const st = OF.oathFireStatus(), e2 = st.find((e) => e.id === H4[2].id);
ok("9 only the hero without a loop is asked (from servant)", e2?.from === "servant" && st.filter((e) => e.from === "servant").length === 1, JSON.stringify(st.map((e) => [e.name, e.from, e.state])));
ok("9 that hero keeps the mesh look meanwhile", lookOn(H4[2]) && T.heroes.get(H4[2].id).fire !== "ready");

// ── 10. tear-down ──
run(0.1);
const views2 = [...T.heroes.values()].map((H) => H.view).filter(Boolean);
fire("canvasTearDown");
ok("10 tear-down: views destroyed, registry clear, no ticker", views2.length === 3 && views2.every((v) => v.back.destroyed) && H4.every((h) => !LS.lookOf(h.id)) && T.heroes.size === 0 && ticks.size === 0);

// ── 11. the rig handle (the canvas redrawn: fresh meshes) ──
for (const h of H4) Object.assign(h.mesh, { tint: 0xffffff, alpha: 1, filters: null });
const R = globalThis.__FU_SERVANT_LOOK__;
R.force(true);
ok("11 force(true): on at once", H4.every(lookOn) && R.status().heroes.length === 4);
R.disable();
ok("11 disable(): off at once, stays off on derive", H4.every((h) => h.mesh.tint === 0xffffff && !h.mesh.filters) && (T.derive(), T.heroes.size === 0), JSON.stringify(H4.map((h) => [h.mesh.tint, h.mesh.filters?.length])) + " " + T.heroes.size);
R.enable(); R.force(null);
ok("11 enable() + force(null): the rules again (state on -> on)", T.heroes.size === 4);
// ── 12. (ascension-flame-pose) the fire is shaped from the art the battler SHOWS, not the art the prepare baked ──
let poseNow = { settled: true };
globalThis.__ONI_BATTLER_POSE__ = { shownArt: () => poseNow };
const texOf = (src) => ({ baseTexture: { resource: { source: { naturalWidth: 40, naturalHeight: 72, src } } } });
const artLoop = (art) => ({ ...loopOf(), art });
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
run(0.9);
const K = H4[1], HK = T.heroes.get(K.id);
K.mesh.texture = texOf("Keren.png");
OF.__oathFireTest.loops.set(K.id, { id: K.id, name: K.name, key: "Keren.png|40x72|1", state: "ready", loop: artLoop("Keren.png"), from: "prepare" });
T.derive(); await settle(); await wait(); run(1 / 60);
ok("12 idle shown + idle bake: that loop drawn, no request", HK.loop?.art === "Keren.png" && HK.fire === "ready" && OF.__oathFireTest.loops.get(K.id).from === "prepare");
// 1 HP: the battler now rests in its Crisis clip (the hurt-looking art); the bake is still the idle art
K.mesh.texture = texOf("Keren_Crisis.webm"); HK.reqAt = -Infinity;
T.derive(); await settle(); await wait();
const eK = OF.__oathFireTest.loops.get(K.id);
ok("12 crisis shown over the idle bake: a re-bake is asked (from servant), keyed by the Crisis art", eK?.from === "servant" && String(eK.key).startsWith("Keren_Crisis.webm|") && eK.cap?.art === "Keren_Crisis.webm",
  JSON.stringify({ from: eK?.from, key: eK?.key }));
run(1 / 60);
ok("12 meanwhile the burning fire stays (no gap) until the new loop is ready", HK.fire === "ready" && HK.view?.front.visible === true);
OF.__oathFireTest.loops.set(K.id, { id: K.id, name: K.name, key: "Keren_Crisis.webm|40x72|1", state: "ready", loop: artLoop("Keren_Crisis.webm"), from: "servant" });
T.derive(); await settle(); run(1 / 60);
ok("12 the Crisis loop ready: the fire is rebuilt from it", HK.loop?.art === "Keren_Crisis.webm" && HK.fire === "ready");
// a hurt one-shot plays (not settled): no re-bake for a passing flinch
const eK2 = OF.__oathFireTest.loops.get(K.id);
poseNow = { settled: false }; K.mesh.texture = texOf("Keren_Hurt.webm"); HK.reqAt = -Infinity;
T.derive(); await settle(); await wait();
ok("12 mid one-shot: no request, the Crisis fire stays", OF.__oathFireTest.loops.get(K.id) === eK2 && HK.loop?.art === "Keren_Crisis.webm");
poseNow = { settled: true }; K.mesh.texture = texOf("Keren_Crisis.webm");
// a hero whose look starts on a stale loop: the wrong shape is never built, the matching bake is asked first
R.disable();
const Z = H4[0];
Z.mesh.texture = texOf("Hina_Crisis.webm");
OF.__oathFireTest.loops.set(Z.id, { id: Z.id, name: Z.name, key: "Hina.png|40x72|1", state: "ready", loop: artLoop("Hina.png"), from: "prepare" });
R.enable(); await settle(); await wait(); run(0.2);
const HZ = T.heroes.get(Z.id), eZ = OF.__oathFireTest.loops.get(Z.id);
ok("12 look starts on a stale loop: no view built from it, a re-bake asked", HZ && !HZ.view && HZ.loop == null && eZ?.from === "servant" && String(eZ.key).startsWith("Hina_Crisis.webm|"),
  JSON.stringify({ view: !!HZ?.view, from: eZ?.from, key: eZ?.key }));
delete globalThis.__ONI_BATTLER_POSE__;

T.tearDown();

console.log(`servant-look: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
