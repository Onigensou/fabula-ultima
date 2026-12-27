// Tests for the CS001 port's camera and freeze options: Camera Pan "Keep following"
// (and {var:Name} token names), and Screen Effect "Freeze frame" / "Unfreeze".
// The plain helpers, what the GM sends and waits, old rows unchanged, and the
// client side against stand-ins for Foundry's canvas, ticker and the page.
// What this cannot check: anything drawn (the grey blend, the vignette, the red
// ring), a real PIXI frame loop stopping and starting, or two clients over a
// socket. Those are sandbox checks.
// Run: node <this file>
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
let fail = 0;
let pass = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
  if (ok) pass++; else fail++;
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------------------
// Stand-ins
// ---------------------------------------------------------------------------
let NOW = 1000;
performance.now = () => NOW;

const registered = new Map();
const handlers = new Map();
const runs = [];
const waits = [];
const cleanups = new Map();
const markers = new Map();
let presents = true;

globalThis.window = globalThis;
console.debug = () => {};
const hooks = new Map();
globalThis.Hooks = { on: (name, fn) => { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn); return 0; }, once: () => 0, off: () => 0, callAll: () => {} };
globalThis.game = { user: { isGM: false } };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};

// A tiny page: enough for the layers and the freeze look.
function el(tag) {
  const e = {
    tagName: String(tag).toUpperCase(), style: {}, children: [], className: "", id: "", parent: null,
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    prepend(c) { c.parent = this; this.children.unshift(c); return c; },
    before(...nodes) { const p = this.parent; if (!p) return; const i = p.children.indexOf(this); for (const n of nodes) n.parent = p; p.children.splice(i, 0, ...nodes); },
    remove() { const p = this.parent; if (!p) return; p.children.splice(p.children.indexOf(this), 1); this.parent = null; },
    querySelectorAll(sel) { return sel === "video" ? this.children.filter(c => c.tagName === "VIDEO") : []; },
    getContext: () => null,
    getAnimations: () => []
  };
  return e;
}
const body = el("body");
globalThis.document = {
  head: el("head"),
  body,
  visibilityState: "visible",
  createElement: el,
  getElementById(id) {
    const walk = (n) => { if (n.id === id) return n; for (const c of n.children ?? []) { const f = walk(c); if (f) return f; } return null; };
    return walk(body);
  }
};
globalThis.getComputedStyle = () => ({ opacity: "0" });
globalThis.innerWidth = 1920;
globalThis.innerHeight = 1080;

// Video and particle stand-ins.
const video = (playing = true) => ({ tagName: "VIDEO", paused: !playing, ended: false, src: "clip.webm", pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); } });

// The canvas: a stage with a pivot and a scale, a ticker run by hand, tokens.
function makeCanvas() {
  const ticker = {
    fns: [], started: true, deltaMS: 1000 / 60, elapsedMS: 1000 / 60,
    add(fn, ctx, priority = 0) { this.fns.push({ fn, priority }); this.fns.sort((a, b) => b.priority - a.priority); },
    remove(fn) { this.fns = this.fns.filter(f => f.fn !== fn); },
    stop() { this.started = false; }, start() { this.started = true; },
    // One frame of ms (only while started, as PIXI).
    frame(ms = 1000 / 60) { if (!this.started) return; this.deltaMS = ms; this.elapsedMS = ms; NOW += ms; for (const { fn } of [...this.fns]) fn(ms / (1000 / 60)); }
  };
  const tokens = [];
  const c = {
    ready: true,
    scene: { id: "s1", tiles: { get: () => null }, tokens: { get: () => null } },
    dimensions: { sceneX: 0, sceneY: 0 },
    grid: { size: 100 },
    stage: { pivot: { x: 500, y: 500 }, scale: { x: 1 }, worldTransform: { a: 1, d: 1, tx: 0, ty: 0 }, children: [] },
    app: { ticker, view: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } },
    tokens: { placeables: tokens, get: (id) => tokens.find(t => t.id === id) ?? null },
    pans: 0,
    pan({ x, y, scale }) { this.pans++; this.stage.pivot.x = x; this.stage.pivot.y = y; this.stage.scale.x = scale; }
  };
  return c;
}
const token = (id, name, x, y, w = 100, h = 200) => ({ id, name, x, y, w, h, actor: null, destroyed: false, get center() { return { x: this.x + this.w / 2, y: this.y + this.h / 2 }; } });
globalThis.canvas = makeCanvas();

const holds = [];
globalThis.__ONI_MOVEMENT_CONTROL_CAMERA_RUNTIME__ = {
  holdCamera: (id) => holds.push(["hold", id]),
  releaseCamera: (id) => holds.push(["release", id]),
  getFollowTarget: () => ({ x: 100, y: 100, scale: 1.5 }),
  getFollowToken: () => null
};

const vars = { "Dodge 1": "Hina", "Dodge 2": "Roland" };
window.oni = { EventSystem: {
  EventRegistry: { register: (d) => registered.set(d.type, d) },
  Client: {
    register: (kind, fn) => handlers.set(kind, fn),
    run: (sourceId, kind, data) => { runs.push({ sourceId, kind, data }); },
    addCleanup: (sourceId, key, fn) => { if (!cleanups.has(sourceId)) cleanups.set(sourceId, new Map()); cleanups.get(sourceId).set(key, fn); },
    removeCleanup: () => {},
    setMarker: (sourceId, key, text) => { markers.set(`${sourceId}:${key}`, text); },
    presents: () => presents
  },
  Flow: { wait: async (sourceId, ms) => { waits.push(ms); return true; } },
  GameState: { getVariable: (n) => vars[n] ?? 0 }
} };

const load = (name) => vm.runInThisContext(readFileSync(resolve(HERE, name), "utf8"), { filename: name });
load("event-logic.js");
load("event-rows-media.js");
load("event-rows-camera.js");
const M = window.oni.EventSystem.RowsMedia;
const C = window.oni.EventSystem.RowsCamera;
const pan = registered.get("cameraPan");
const fx = registered.get("screenEffect");
const send = (kind, data, sourceId = "tile1") => handlers.get(kind)(data, { sourceId, sceneId: "s1", presents });
const runCleanups = (sourceId, opts = {}) => { const m = cleanups.get(sourceId); cleanups.delete(sourceId); for (const fn of m?.values() ?? []) fn(opts); };

// ===========================================================================
// Camera Pan: Keep following
// ===========================================================================
check("Camera Pan: Keep following is off by default, aimed at the centre",
  pan.defaultData.follow === false && pan.defaultData.followDy === 0 && pan.defaultData.mode === "offset");

// The follow's easing: the mockup's k = 1 - e^(-6 dt), dt at most 0.05 s.
check("follow share at 60 fps = 1 - e^(-0.1)", near(C.followShare(1000 / 60), 1 - Math.exp(-0.1)));
check("follow share: a long frame counts as 0.05 s (mockup clamp)", near(C.followShare(500), 1 - Math.exp(-0.3)));
check("follow share: no time, no move", C.followShare(0) === 0);
const st = C.followStep({ x: 0, y: 0 }, { x: 100, y: -50 }, 1000 / 60);
check("follow step moves that share of the way", near(st.x, 100 * (1 - Math.exp(-0.1))) && near(st.y, -50 * (1 - Math.exp(-0.1))));
const fp = C.followPoint0({ x: 800, y: 900, w: 200, h: 300 }, -70);
check("follow aim: the drawn box's centre, followDy lower", fp.x === 900 && fp.y === 980, JSON.stringify(fp));

// GM side: what it sends.
runs.length = 0; waits.length = 0;
await pan.execute({ type: "cameraPan", mode: "token", name: "Carriage", zoom: 1.6, seconds: 0.8, motion: "smooth", wait: false, follow: true, followDy: -70 }, { tileId: "tile1", tokenId: "party" });
check("follow row (mockup's chase pan) sends follow + followDy",
  runs.length === 1 && runs[0].kind === "camera.pan" && runs[0].data.follow === true && runs[0].data.followDy === -70 && runs[0].data.durationMs === 800 && runs[0].data.zoom === 1.6, JSON.stringify(runs[0]?.data));
check("follow row with wait off: no wait", waits.length === 0);

runs.length = 0; waits.length = 0;
await pan.execute({ type: "cameraPan", mode: "token", name: "Carriage", zoom: 1.3, seconds: 1.2, follow: true, followDy: 20, wait: true }, { tileId: "tile1" });
check("follow row with wait on: waits the zoom's glide (1.2 s)", waits.length === 1 && waits[0] === 1200);

runs.length = 0;
await pan.execute({ type: "cameraPan", mode: "token", name: "Carriage", zoom: 0, seconds: 1, motion: "smooth", wait: false }, { tileId: "tile1", tokenId: "party" });
const OLD_KEYS = ["mode", "dx", "dy", "name", "x", "y", "partyTokenId", "zoom", "durationMs", "motion"];
check("old token row (no follow field): the same message as before",
  JSON.stringify(Object.keys(runs[0].data)) === JSON.stringify(OLD_KEYS), JSON.stringify(Object.keys(runs[0].data)));

runs.length = 0;
await pan.execute({ type: "cameraPan", mode: "point", x: 10, y: 20, follow: true, followDy: 5, wait: false }, { tileId: "tile1" });
check("follow only applies to a named token", !("follow" in runs[0].data));

runs.length = 0;
await pan.execute({ type: "cameraPan", mode: "token", name: "{var:Dodge 1}", follow: true, wait: false }, { tileId: "tile1" });
check("{var:Name} token name is read on the GM", runs[0].data.name === "Hina", runs[0].data.name);
runs.length = 0;
await pan.execute({ type: "cameraPan", mode: "twoShot", name: "{var:Dodge 2}", wait: false }, { tileId: "tile1" });
check("{var:Name} also for a two-shot", runs[0].data.name === "Roland");
runs.length = 0;
await pan.execute({ type: "cameraPan", mode: "party", name: "", zoom: 2, seconds: 1.6, motion: "smooth", wait: false }, { tileId: "tile1" });
check("mockup J: 'Back to the party' is the existing party mode", runs[0].data.mode === "party" && runs[0].data.durationMs === 1600);

check("summary: Keep following names the token", pan.summary({ mode: "token", name: "Carriage", follow: true }) === 'Keep following "Carriage"');
check("summary: an old token row reads as before", pan.summary({ mode: "token", name: "Carriage" }) === "A named token");

// Client side: the camera rides with a moving token.
const carriage = token("car", "Carriage", 785, 840, 100, 200); // centre (835, 940)
canvas.tokens.placeables.push(carriage);
canvas.stage.pivot.x = 835; canvas.stage.pivot.y = 600; canvas.stage.scale.x = 1;
presents = true;
send("camera.pan", { mode: "token", name: "Carriage", zoom: 1.6, durationMs: 800, motion: "smooth", follow: true, followDy: -70 });
check("follow takes the camera from the walk follow", holds.some(([k, id]) => k === "hold" && id === "event-camera"));
check("follow is on", C.isFollowing() === true);
// 400 ms: half the zoom glide.
for (let i = 0; i < 24; i++) canvas.app.ticker.frame(1000 / 60);
check("zoom eases in over the duration (half way ~ 1.3)", near(canvas.stage.scale.x, 1.3, 0.02), String(canvas.stage.scale.x));
for (let i = 0; i < 40; i++) canvas.app.ticker.frame(1000 / 60);
check("zoom lands on 1.6", near(canvas.stage.scale.x, 1.6, 1e-9), String(canvas.stage.scale.x));
// The token drives north; the camera follows it.
for (let i = 0; i < 120; i++) { carriage.y -= 2; canvas.app.ticker.frame(1000 / 60); }
const aimY = carriage.y + 100 - 70;
check("camera rides with the token (within a few px of its aim)", Math.abs(canvas.stage.pivot.y - aimY) < 25 && near(canvas.stage.pivot.x, 835, 0.5), `${canvas.stage.pivot.y} vs ${aimY}`);
// Mockup check: one frame from rest moves 1 - e^(-0.1) of the way.
canvas.stage.pivot.y = aimY - 100;
canvas.app.ticker.frame(1000 / 60);
check("one frame closes 1 - e^(-0.1) of the gap (mockup smoothing)", near(canvas.stage.pivot.y, aimY - 100 + 100 * (1 - Math.exp(-0.1)), 0.01), String(canvas.stage.pivot.y));

// The next Camera Pan stops it.
send("camera.pan", { mode: "point", x: 400, y: 400, zoom: 0, durationMs: 0, motion: "smooth" });
check("the next Camera Pan stops the follow", C.isFollowing() === false && canvas.stage.pivot.x === 400 && canvas.stage.pivot.y === 400);
const yBefore = canvas.stage.pivot.y;
carriage.y -= 300; canvas.app.ticker.frame(1000 / 60);
check("after it, the camera no longer moves with the token", canvas.stage.pivot.y === yBefore);

// Token gone: the follow stops and the camera stays.
send("camera.pan", { mode: "token", name: "Carriage", zoom: 0, durationMs: 0, follow: true, followDy: 0 });
canvas.app.ticker.frame(1000 / 60);
canvas.tokens.placeables.splice(canvas.tokens.placeables.indexOf(carriage), 1);
const stay = { ...canvas.stage.pivot };
canvas.app.ticker.frame(1000 / 60);
check("token gone: follow stops, the camera stays", C.isFollowing() === false && canvas.stage.pivot.x === stay.x && canvas.stage.pivot.y === stay.y);
canvas.tokens.placeables.push(carriage);

// The event's end stops it and gives the camera back.
send("camera.pan", { mode: "token", name: "Carriage", zoom: 0, durationMs: 0, follow: true, followDy: 0 });
check("follow on again", C.isFollowing() === true);
holds.length = 0;
runCleanups("tile1");
check("event end: follow stops", C.isFollowing() === false);
for (let i = 0; i < 80; i++) canvas.app.ticker.frame(1000 / 60);
check("event end: camera glides back and is released", holds.some(([k]) => k === "release") && C.isHolding() === false);

// ===========================================================================
// Camera Pan: past the map's edge
// ===========================================================================
{
  // A 1600 x 1000 map, a sheep in its lower left corner; the window is 1920 x 1080.
  Object.assign(canvas.dimensions, { sceneWidth: 1600, sceneHeight: 1000 });
  const sheep = token("sheep", "Sheep", 100, 700, 100, 100);   // centre (150, 750)
  canvas.tokens.placeables.push(sheep);
  const row = { type: "cameraPan", mode: "token", name: "Sheep", zoom: 4, zoomFrame: true, seconds: 1, wait: false };
  runs.length = 0;
  await pan.execute(row, { tileId: "tile1" });
  check("past the edge: an old framed row sends the same message as before", runs[0].data.zoomFrame === true && !("pastEdge" in runs[0].data));
  send("camera.pan", { ...runs[0].data, durationMs: 0 });
  check("framed: the view stops at the map's left edge", near(canvas.stage.pivot.x, 240, 0.01) && near(canvas.stage.pivot.y, 750, 0.01), JSON.stringify(canvas.stage.pivot));
  runs.length = 0;
  await pan.execute({ ...row, pastEdge: true }, { tileId: "tile1" });
  check("past the edge: the row says so to every client", runs[0].data.pastEdge === true);
  send("camera.pan", { ...runs[0].data, durationMs: 0 });
  check("past the edge: the token is in the middle of the picture", near(canvas.stage.pivot.x, 150, 0.01) && near(canvas.stage.pivot.y, 750, 0.01), JSON.stringify(canvas.stage.pivot));
  send("camera.pan", { ...runs[0].data, pastEdge: undefined, durationMs: 1000, motion: "smooth" });
  canvas.app.ticker.frame(1000 / 60);
  check("coming back: the picture glides in, no jump to the edge on the first frame", canvas.stage.pivot.x < 155, String(canvas.stage.pivot.x));
  for (let i = 0; i < 70; i++) canvas.app.ticker.frame(1000 / 60);
  check("coming back: it ends at the edge", near(canvas.stage.pivot.x, 240, 0.01), String(canvas.stage.pivot.x));
  runs.length = 0;
  await pan.execute({ ...row, zoomFrame: false, pastEdge: true }, { tileId: "tile1" });
  check("past the edge means nothing without the 1920 x 1080 frame", !("pastEdge" in runs[0].data));

  // A player's camera is fenced in by the camera authority: here, a pan cannot go left of 240 while the fence is up.
  let held = 0, openings = 0;
  const freePan = canvas.pan;
  globalThis.CONFIG = { Canvas: { maxZoom: 3 } };
  canvas.app.renderer = { background: { color: 0x999999 } };
  canvas.primary = { _backgroundColor: [0.6, 0.6, 0.6] };
  canvas.pan = function (v) { return freePan.call(this, { x: held > 0 ? v.x : Math.max(240, v.x), y: v.y, scale: Math.min(CONFIG.Canvas.maxZoom, v.scale) }); };
  globalThis.FUCompanion = { api: { cameraAuthority: { suspend: () => { held++; openings++; }, resume: () => { held = Math.max(0, held - 1); } } } };
  runCleanups("tile1"); for (let i = 0; i < 80; i++) canvas.app.ticker.frame(1000 / 60);
  const msg = { mode: "token", name: "Sheep", zoom: 4, zoomFrame: true, durationMs: 0 };
  openings = 0;
  send("camera.pan", msg);
  check("the fence: a framed pan never opens it", openings === 0 && near(canvas.stage.pivot.x, 240, 0.01));
  send("camera.pan", { ...msg, pastEdge: true });
  check("the fence: a past-the-edge pan steps over it and closes it again", near(canvas.stage.pivot.x, 150, 0.01) && openings > 0 && held === 0, JSON.stringify({ x: canvas.stage.pivot.x, openings, held }));
  check("past the edge: as close as the row says, and Foundry's zoom limit is back after", near(canvas.stage.scale.x, 4) && CONFIG.Canvas.maxZoom === 3, String(canvas.stage.scale.x));
  check("past the edge: black beside the map", canvas.app.renderer.background.color === 0 && canvas.primary._backgroundColor.join() === "0,0,0");
  send("camera.pan", { ...msg, durationMs: 500 });
  canvas.app.ticker.frame(1000 / 60);
  check("the fence: still open while the camera glides back", canvas.stage.pivot.x < 155, String(canvas.stage.pivot.x));
  for (let i = 0; i < 40; i++) canvas.app.ticker.frame(1000 / 60);
  check("back at the edge: the scene's own colours again", canvas.app.renderer.background.color === 0x999999 && canvas.primary._backgroundColor.join() === "0.6,0.6,0.6");
  openings = 0;
  send("camera.pan", { ...msg, zoomFrame: false });
  check("the fence: up again for every later pan of the event", openings === 0 && near(canvas.stage.pivot.x, 240, 0.01), String(canvas.stage.pivot.x));
  send("camera.pan", { ...msg, pastEdge: true });
  send("camera.pan", { ...msg, zoomFrame: false, durationMs: 200 });
  for (let i = 0; i < 20; i++) canvas.app.ticker.frame(1000 / 60);
  openings = 0;
  send("camera.pan", { ...msg, zoomFrame: false });
  check("the fence: a row without the frame closes it too, once it has arrived", openings === 0 && held === 0);
  send("camera.pan", { ...msg, pastEdge: true });
  runCleanups("tile1"); for (let i = 0; i < 80; i++) canvas.app.ticker.frame(1000 / 60);
  check("the event ends past the edge: camera home, colours, limit and fence back", C.isHolding() === false && canvas.app.renderer.background.color === 0x999999 && CONFIG.Canvas.maxZoom === 3 && held === 0);
  canvas.pan = freePan;
  delete globalThis.FUCompanion;
  delete globalThis.CONFIG;
  canvas.tokens.placeables.splice(canvas.tokens.placeables.indexOf(sheep), 1);
  runCleanups("tile1"); for (let i = 0; i < 80; i++) canvas.app.ticker.frame(1000 / 60);
}

// The GM (not presenting) is not moved.
presents = false;
const gmPans = canvas.pans;
send("camera.pan", { mode: "token", name: "Carriage", zoom: 0, durationMs: 0, follow: true, followDy: 0 });
canvas.app.ticker.frame(1000 / 60);
check("GM camera is not moved by a follow; chip says camera away", canvas.pans === gmPans && markers.get("tile1:camera") === "camera away");
presents = true;

// ===========================================================================
// Screen Effect: Freeze frame / Unfreeze
// ===========================================================================
check("Freeze frame and Unfreeze are in the Effect list", fx.summary({ effect: "freeze" }) === "Freeze frame" && fx.summary({ effect: "unfreeze" }) === "Unfreeze");
check("summary names the marked token", fx.summary({ effect: "freeze", target: "{var:Dodge 1}" }) === 'Freeze frame · marks "{var:Dodge 1}"');
check("summary of an old effect unchanged", fx.summary({ effect: "fadeOut" }) === "Fade out" && fx.summary({ effect: "flash", target: "x" }) === "Flash");
check("Screen Effect defaults unchanged", JSON.stringify(fx.defaultData) === JSON.stringify({ type: "screenEffect", effect: "fadeOut", color: "#000000", strength: 0, seconds: 0.8, wait: true }));

// GM side.
runs.length = 0; waits.length = 0;
await fx.execute({ type: "screenEffect", effect: "freeze", target: "{var:Dodge 1}", color: "#000000", strength: 0, seconds: 0.25, wait: true }, { tileId: "tile1" });
check("freeze (mockup row) sends the target by its stored name, 220 ms",
  runs.length === 1 && runs[0].kind === "screen.effect" && runs[0].data.effect === "freeze" && runs[0].data.target === "Hina" && runs[0].data.durationMs === 220, JSON.stringify(runs[0]?.data));
check("freeze with wait: waits 220 ms (the look coming in), not the row's 0.25 s", waits.length === 1 && waits[0] === 220);
runs.length = 0; waits.length = 0;
await fx.execute({ type: "screenEffect", effect: "freeze", target: "", wait: false }, { tileId: "tile1" });
check("freeze with wait off: no wait", waits.length === 0 && runs[0].data.target === "");
runs.length = 0; waits.length = 0;
await fx.execute({ type: "screenEffect", effect: "unfreeze", color: "#000000", strength: 0, seconds: 0, wait: true }, { tileId: "tile1" });
check("unfreeze never waits (mockup), 160 ms out", waits.length === 0 && runs[0].data.effect === "unfreeze" && runs[0].data.durationMs === 160);

runs.length = 0; waits.length = 0;
await fx.execute({ type: "screenEffect", effect: "fadeOut", color: "#000000", strength: 0, seconds: 0.8, wait: true }, { tileId: "tile1" });
check("old fade row: the same message and wait as before",
  JSON.stringify(Object.keys(runs[0].data)) === JSON.stringify(["effect", "color", "strength", "durationMs"]) && runs[0].data.durationMs === 800 && waits[0] === 800);

// Plain helpers.
check("look strength: half way in at 110 ms, eased", near(M.freezeAlpha({ from: 0, to: 1, startedAt: 0, ms: 220 }, 110), 0.5));
check("look strength: quarter way in is eased (quad in-out)", near(M.freezeAlpha({ from: 0, to: 1, startedAt: 0, ms: 220 }, 55), 2 * 0.25 * 0.25));
check("look strength: full at 220 ms and after", M.freezeAlpha({ from: 0, to: 1, startedAt: 0, ms: 220 }, 220) === 1 && M.freezeAlpha({ from: 0, to: 1, startedAt: 0, ms: 220 }, 999) === 1);
check("look strength: out over 160 ms", near(M.freezeAlpha({ from: 1, to: 0, startedAt: 0, ms: 160 }, 80), 0.5) && M.freezeAlpha({ from: 1, to: 0, startedAt: 0, ms: 160 }, 160) === 0);
check("freeze numbers as the mockup", M.FREEZE.inMs === 220 && M.FREEZE.outMs === 160 && M.FREEZE.grey === 0.8 && M.FREEZE.castAlpha === 0.1 && M.FREEZE.vignette.alpha === 0.42 && M.FREEZE.marker.color === "#ff4a3d");

// Marker: the mockup's ring r = (tokenH * .55 + 10 p) * z, ellipse r x .45r at y - 4, "!" at y - tokenH z - 18 - 6p.
const tPeak = 160 * Math.PI / 2;  // sin = 1, p = 1
const g1 = M.markerGeometry({ x: 960, y: 700, heightPx: 150 }, 1, tPeak, 1);
check("marker at full pulse matches the mockup",
  near(g1.rx, 92.5) && near(g1.ry, 92.5 * 0.45) && near(g1.y, 696) && near(g1.bangY, 700 - 150 - 24) && near(g1.pulse, 1), JSON.stringify(g1));
const g2 = M.markerGeometry({ x: 960, y: 700, heightPx: 150 }, 2, 0, 1);
check("marker scales with the zoom (p = 0.5 at t 0)", near(g2.rx, (150 * 0.55 + 5) * 2) && near(g2.bangY, 700 - 300 - 21));
const g3 = M.markerGeometry({ x: 0, y: 0, heightPx: 100 }, 1, 300, 2);
check("dash crawl: 1 px per 30 ms (screen px scale with the window)", near(g3.dashOffset, -20) && near(g3.y, -8));

// What can be paused.
const vA = video(true), vB = video(false);
const emitter = { autoUpdate: true }, idle = { autoUpdate: false };
const rain = { speed: 1, uniforms: { time: 0 } };
const root = { children: [] };
const loop = { children: [root] };
root.children.push(
  { texture: { baseTexture: { resource: { source: vA } } }, children: [] },
  { children: [{ texture: { baseTexture: { resource: { source: vB } } } }, loop] },
  { emitters: [emitter, idle] },
  { shader: rain },
  { shader: { speed: 0, uniforms: { time: 0 } } },
  { texture: { baseTexture: { resource: { source: { tagName: "IMG" } } } } }
);
const found = M.collectFreezable(root);
check("collect: video textures (playing or not), emitters on auto-update, shader weather with a speed",
  found.videos.has(vA) && found.videos.has(vB) && found.videos.size === 2 && found.emitters.length === 1 && found.emitters[0] === emitter && found.shaders.length === 1 && found.shaders[0] === rain);
check("collect: a loop in the tree does not hang", true);

// Holding Foundry's animations.
const RUN = 1;
const anims = { "Token.a.animate": { time: 100, state: RUN }, "canvas.animatePan": { time: 50, state: RUN }, waiting: { time: 0, state: 0 } };
const sym = Symbol("unnamed");
anims[sym] = { time: 40, state: RUN };
const held = M.holdAnimationsStep(anims, 16, RUN);
check("hold: running animations give back the frame's time", anims["Token.a.animate"].time === 84 && anims[sym].time === 24 && held === 2);
check("hold: the camera pan and waiting ones are left alone", anims["canvas.animatePan"].time === 50 && anims.waiting.time === 0);

// Client side, a player: the frame loop stops, clips and particles pause, the look comes in.
const cv = makeCanvas();
globalThis.canvas = cv;
const dodger = token("hina", "Hina", 600, 500, 100, 150);
cv.tokens.placeables.push(dodger);
const tokVideo = video(true), weatherEm = { autoUpdate: true }, fog = { speed: 0.5, uniforms: { time: 3 } };
cv.stage.children.push({ texture: { baseTexture: { resource: { source: tokVideo } } } }, { emitters: [weatherEm] }, { shader: fog });
const screenClip = video(true);
const scr = document.createElement("div"); scr.id = "oni-event-screen-layer"; body.appendChild(scr); scr.appendChild(screenClip);
let boardShake = false;
const board = document.createElement("canvas"); board.id = "board"; board.getAnimations = () => [{ cancel: () => { boardShake = true; } }]; body.appendChild(board);
globalThis.CanvasAnimation = { animations: { "Token.hina.animate": { time: 100, state: 1 } }, STATES: { RUNNING: 1 } };
globalThis.game.user.isGM = false;
presents = true;
markers.clear();

const t0 = M.sceneNow();
send("screen.effect", { effect: "freeze", target: "Hina", durationMs: 220 }, "ev1");
check("player: frozen", M.isFrozen() === true && M.isEventFrozen("ev1") === true);
check("player: the frame loop is stopped", cv.app.ticker.started === false);
check("player: map clips, screen clips, particles and shader weather pause",
  tokVideo.paused && screenClip.paused && weatherEm.autoUpdate === false && fog.speed === 0);
check("player: a shake in progress is dropped", boardShake === true);
check("player: the look sits under the screen layer (grey blend, then paint)",
  body.children.indexOf(scr) >= 2 && body.children[body.children.indexOf(scr) - 2].className === "oni-event-freeze-grey" && body.children[body.children.indexOf(scr) - 1].className === "oni-event-freeze-paint");
check("player: the grey blends by saturation", body.children.find(c => c.className === "oni-event-freeze-grey").style.mixBlendMode === "saturation");
check("chip says frozen", markers.get("ev1:freeze") === "frozen");
NOW += 5000;
check("scene clock stands still while frozen", near(M.sceneNow(), t0, 1e-6), `${M.sceneNow()} vs ${t0}`);

send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev1");
check("unfreeze: runs on", M.isFrozen() === false && M.isEventFrozen("ev1") === false && markers.get("ev1:freeze") === null);
check("unfreeze: frame loop, clips, particles and weather resume",
  cv.app.ticker.started === true && !tokVideo.paused && !screenClip.paused && weatherEm.autoUpdate === true && fog.speed === 0.5);
NOW += 100;
check("scene clock runs again, without the frozen 5 s", near(M.sceneNow(), t0 + 100, 1e-6));

// A video that was already paused stays paused.
const stillVideo = video(false);
cv.stage.children.push({ texture: { baseTexture: { resource: { source: stillVideo } } } });
send("screen.effect", { effect: "freeze", target: "", durationMs: 220 }, "ev2");
send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev2");
check("a clip paused before the freeze stays paused after", stillVideo.paused === true);

// The event ends while frozen: it runs on.
send("screen.effect", { effect: "freeze", target: "Hina", durationMs: 220 }, "ev3");
check("frozen again", M.isFrozen() && cv.app.ticker.started === false);
runCleanups("ev3");
check("event end while frozen: unfrozen, frame loop running", M.isFrozen() === false && cv.app.ticker.started === true && M.isEventFrozen("ev3") === false);

// A scene change while frozen: the next map must draw.
send("screen.effect", { effect: "freeze", target: "", durationMs: 220 }, "ev4");
for (const fn of hooks.get("canvasTearDown") ?? []) fn();
check("scene teardown while frozen: frame loop restarted", M.isFrozen() === false && cv.app.ticker.started === true);

// A frame loop someone else stopped (a minigame) is left to them.
cv.app.ticker.started = false;
send("screen.effect", { effect: "freeze", target: "", durationMs: 220 }, "ev5");
send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev5");
check("a loop stopped by someone else is not started by Unfreeze", cv.app.ticker.started === false);
cv.app.ticker.started = true;

// A GM viewing as a player: the look and held animations, never a stopped loop.
globalThis.game.user.isGM = true;
const nFns = cv.app.ticker.fns.length;
send("screen.effect", { effect: "freeze", target: "Hina", durationMs: 220 }, "ev6");
check("GM viewing as a player: loop keeps running, animations held", cv.app.ticker.started === true && cv.app.ticker.fns.length === nFns + 1);
const before = CanvasAnimation.animations["Token.hina.animate"].time;
cv.app.ticker.frame(16);
check("GM viewing as a player: a token walk does not advance", CanvasAnimation.animations["Token.hina.animate"].time === before - 16);
send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev6");
check("GM viewing as a player: hold removed on Unfreeze", cv.app.ticker.fns.length === nFns);

// The GM not viewing as a player: only the chip and the event's state.
presents = false;
markers.clear();
send("screen.effect", { effect: "freeze", target: "Hina", durationMs: 220 }, "ev7");
check("GM: not frozen itself, but knows the event is", M.isFrozen() === false && M.isEventFrozen("ev7") === true && markers.get("ev7:freeze") === "frozen" && cv.app.ticker.started === true);
send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev7");
check("GM: unfreeze clears it", M.isEventFrozen("ev7") === false);
presents = true;
globalThis.game.user.isGM = false;

// A glide caught by a freeze runs on after it (scene clock).
globalThis.canvas = cv;
cv.stage.pivot.x = 0; cv.stage.pivot.y = 0; cv.stage.scale.x = 1;
send("camera.pan", { mode: "point", x: 1000, y: 0, zoom: 0, durationMs: 1000, motion: "smooth" }, "ev8");
for (let i = 0; i < 30; i++) cv.app.ticker.frame(1000 / 60);   // 500 ms: half way
const half = cv.stage.pivot.x;
send("screen.effect", { effect: "freeze", target: "", durationMs: 220 }, "ev8");
NOW += 3000;   // frozen 3 s (a player's loop is stopped: no frames)
send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev8");
cv.app.ticker.frame(1000 / 60);
check("glide resumes from where it stood, not at its end", near(half, 500, 15) && cv.stage.pivot.x < 600 && cv.stage.pivot.x > half, `${half} -> ${cv.stage.pivot.x}`);
runCleanups("ev8", { sceneGone: true });

// GM-side sleep that skips frozen time (for a timer-driven row such as Move Token).
presents = false;
NOW = performance.now();
const realNow = () => Date.now();
performance.now = realNow;
const tA = realNow();
const sleeping = M.sceneSleep("ev9", 60, { stepMs: 5 });
send("screen.effect", { effect: "freeze", target: "", durationMs: 220 }, "ev9");
await new Promise(r => setTimeout(r, 100));
send("screen.effect", { effect: "unfreeze", durationMs: 160 }, "ev9");
await sleeping;
const took = realNow() - tA;
check("sceneSleep does not count the event's frozen time", took >= 150, `${took} ms`);
const tB = realNow();
await M.sceneSleep("ev10", 30, { stepMs: 5 });
check("sceneSleep without a freeze is a plain sleep", realNow() - tB >= 28 && realNow() - tB < 200);

// ---------------------------------------------------------------------------
// Zoom for a 1920 x 1080 frame (Oni 12-24: the game must frame shots like the mockup)
// ---------------------------------------------------------------------------
check("frame share: a 1920 x 1080 window is 1", near(C.frameShare({ w: 1920, h: 1080 }), 1));
check("frame share: a 1500 x 780 window uses the tighter side", near(C.frameShare({ w: 1500, h: 780 }), 780 / 1080));
check("frame share: a 2560 x 1080 ultrawide keeps 1080p framing", near(C.frameShare({ w: 2560, h: 1080 }), 1));
{
  const d = { sceneX: 384, sceneY: 576, sceneWidth: 1536, sceneHeight: 2304 };
  const v = C.clampToImage({ x: 0, y: 0, scale: 1.25 }, { w: 1920, h: 1080 }, d);
  check("clamp: an image exactly as wide as the view is centred across", near(v.x, 384 + 768));
  check("clamp: the top edge holds (half the view below the image top)", near(v.y, 576 + 1080 / 2 / 1.25));
  const w = C.clampToImage({ x: 1152, y: 99999, scale: 1.25 }, { w: 1920, h: 1080 }, d);
  check("clamp: the bottom edge holds", near(w.y, 576 + 2304 - 1080 / 2 / 1.25));
  const m = C.clampToImage({ x: 1000, y: 1500, scale: 2 }, { w: 1920, h: 1080 }, d);
  check("clamp: a point well inside is kept", near(m.x, 1000) && near(m.y, 1500));
  const small = C.clampToImage({ x: 0, y: 0, scale: 0.3 }, { w: 1920, h: 1080 }, d);
  check("clamp: an image smaller than the view is centred both ways", near(small.x, 384 + 768) && near(small.y, 576 + 1152));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log("SOME FAILED"); process.exitCode = 1; } else console.log("all passed");
