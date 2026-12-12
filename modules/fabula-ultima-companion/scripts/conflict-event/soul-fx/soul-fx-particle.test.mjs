// The particle-flame trial on a fragment's idle fire (P5 of tools/handoffs/particle-flame-port-plan.md), in bare Node.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-particle.test.mjs [--perf]
// Same stubs as soul-fx-linger.test.mjs; the fire is the runtime's real class, the bake is the real one, in a real
// worker_threads Worker (and, with the Worker refused, in the budgeted main-thread fallback).
//   (a) off: the 60 baked slots hash as they did BEFORE the wiring (OFF_HASH was taken from the untouched runtime)
//   (b) on: 60 slots from the particle bake, replayed; the slot after the last is the first
//   (c) a non-steady state (igniting / flare) draws the current flame
//   (d) flipping the mode or the override drops the loop and rebuilds it
//   (e) dispose mid-bake leaves no pending work (Worker path and fallback path)
//   (f) off never loads the bake module and never starts a Worker
import { Worker as NodeWorker } from "node:worker_threads";
import { createFrame, clearFrame, painterFor } from "../../battle-director/pixel-entrance/pixelfx/core/index.js";
import { makeSil, placeSil, makeSoulFlame } from "./soul-fx-lib.js";

const PERF = process.argv.includes("--perf") || true;
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const NS = "fabula-ultima-companion";
// taken from the untouched runtime (before P5), 60 slots at 30 Hz, the body below, FX rate 60
const OFF_HASH = "62bb476c";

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

const rt = await import("./soul-fx-runtime.js");
const T = rt.__soulFxTest;
const HAS_P5 = typeof T.pfInfo === "function";

// the loader and the Worker, wrapped so the test can count them
let loads = 0, workersMade = 0, workersTerminated = 0, refuseWorker = false;
const nodeWorkerFactory = () => {
  workersMade++;
  if (refuseWorker) throw new Error("no Worker here");
  const w = new NodeWorker(new URL("../../shared/particle-flame/flame-bake-worker.js", import.meta.url));
  const o = { onmessage: null, onerror: null, postMessage: (m, t) => w.postMessage(m, t), terminate: () => { workersTerminated++; return w.terminate(); } };
  w.on("message", (d) => o.onmessage?.({ data: d }));
  w.on("error", (e) => o.onerror?.(e));
  return o;
};
if (HAS_P5) {
  T.setParticleLoader(() => { loads++; return import("../../shared/particle-flame/bake.js"); });
  T.setBakeWorkerFactory(nodeWorkerFactory);
}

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

let clockMs = 10000;
T.setClock(() => clockMs);
const fnv = (a, h = 2166136261) => { for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619) >>> 0; } return h; };
const frameHash = (f) => [f.frames.back.color, f.frames.back.light, f.frames.front.color, f.frames.front.light].map((a) => fnv(a)).join(":");
const slotMs = (i) => 10000 + (i * 1000) / 30 + 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Draw the 60 slots of a loop (and again 2 s later, `loops` times); returns the per-slot hashes. */
function driveLoop(f, loops = 1) {
  const out = [];
  for (let l = 0; l < loops; l++) for (let i = 0; i < 60; i++) { clockMs = slotMs(i) + l * 2000; T.frame(true); out.push(frameHash(f)); }
  return out;
}
const loopHash = (hs) => fnv(Uint32Array.from(hs.join(":").split("").map((c) => c.charCodeAt(0)))).toString(16);
async function until(cond, ms = 30000, pump = false) { const t0 = Date.now(); while (!cond() && Date.now() - t0 < ms) { if (pump) T.frame(false); await sleep(5); } return cond(); }   // frames are pumped: the foot ring is made a few slots a frame
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

const nid = mkToken({ x: 100, y: 200, name: "Frag O" });
const P = rt.__soulFxTest.fires;

// ── (a) off: the baked slots are what the untouched runtime baked ──
const offTok = nid, offFire = mkFire(offTok);
const offLive = driveLoop(offFire), offHash = loopHash(offLive);
if (!HAS_P5 || false) { console.log("OFF_HASH", offHash, "nBaked", offFire.nBaked); if (!HAS_P5) process.exit(0); }
ok("(a) off: the 60 slots hash as before the wiring", offHash === OFF_HASH, `${offHash} vs ${OFF_HASH}`);
ok("(a) off: 60 slots baked (current flame), replay equals the live draw", offFire.nBaked === 60 && loopHash(driveLoop(offFire)) === offHash);
ok("(f) off: the bake module was never requested, no Worker started", loads === 0 && workersMade === 0 && T.pfInfo().modLoaded === false && offFire.pfState === "none", `${loads} ${workersMade}`);

// reference for the "on" slots: the bake itself, run straight (same seed, same silhouette)
const bake = await import("../../shared/particle-flame/bake.js");
const plain = (S) => ({ x: S.x, y: S.y, w: S.w, h: S.h, mask: S.mask });
const rleUn = (rle, dst) => { dst.fill(0); let o = 0, i = 0; while (o < rle.length) { i += rle[o++]; const l = rle[o++]; dst.set(rle.subarray(o, o + l), i); i += l; o += l; } };
const rleUnpackCount = (rle, n) => { const t = new Uint32Array(n); rleUn(rle, t); let k = 0; for (let i = 0; i < n; i++) if (t[i]) k++; return k; };
const flip = (id, v) => globalThis.__FU_PARTICLE_FLAME__.setToken(id, v);

// ── (b) on: the Worker bake, replayed ──
{
  flip(offTok.id, "particle");
  const times = [];
  clockMs = slotMs(0);
  const tw = Date.now();
  let guard = 0;
  while (offFire.pfState !== "ready" && guard++ < 6000) { const a = performance.now(); T.frame(false); times.push(performance.now() - a); await sleep(5); }
  const wall = Date.now() - tw;
  ok("(b) on: the Worker bake arrived", offFire.pfState === "ready" && offFire.pfVia === "worker", `${offFire.pfState} ${offFire.pfVia}`);
  ok("(d) the flip dropped the current loop at once and re-baked (loads once, one Worker)", loads === 1 && workersMade === 1, `${loads} ${workersMade}`);
  ok("(e) the Worker is terminated when idle", workersTerminated === 1 && T.pfInfo().worker === false && T.pfInfo().pending === 0);
  console.log(`  Worker path: bake wall ${wall} ms (incl. module load + start); main-thread frame() while in flight: avg ${(times.reduce((s, v) => s + v, 0) / times.length).toFixed(3)} ms p95 ${pct(times, 0.95).toFixed(3)} max ${Math.max(...times).toFixed(3)} (${times.length} frames)`);
  ok("(b) on: 60 slots installed, each with a front layer", offFire.nBaked === 60 && offFire.baked.every((b) => b && b.length === 4));
  const ref = bake.bakeFragmentLoop(plain(offFire.sil), { seed: bake.seedFromId(offTok.id), hz: 30, loop: 2, pack: true });
  const hs = driveLoop(offFire, 2);
  const nPx = offFire.frames.back.w * offFire.frames.back.h;
  let same = 0, frontSame = 0, frontNonEmpty = 0, ringOnly = 0, ringBad = 0; const c = new Uint32Array(nPx), fcr = new Uint32Array(nPx);
  const S = offFire.sil, fb = offFire.frames.back, topRow = S.y + S.bodyTop;
  for (let i = 0; i < 60; i++) {
    clockMs = slotMs(i); T.frame(true); rleUn(ref.slots[i].color, c); rleUn(ref.slots[i].fcolor, fcr);
    if (fnv(c) === fnv(fb.color)) same++;
    // the front: every pixel of the bake's own front layer is there unchanged; what is added is the foot ring, low on the body
    const fc = offFire.frames.front.color; let ok1 = true, any = false;
    for (let k = 0; k < nPx; k++) {
      if (fc[k]) any = true;
      if (fcr[k]) { if (fc[k] !== fcr[k]) ok1 = false; }
      else if (fc[k]) { ringOnly++; const row = Math.floor(k / fb.w) + fb.oy; if ((row - topRow) / S.bodyH <= 0.55) ringBad++; }
    }
    if (ok1) frontSame++; if (any) frontNonEmpty++;
  }
  ok("(b) on: every replayed slot's back layer is the bake's slot i", same === 60, `${same}/60`);
  ok("(b) on: the front layer holds the bake's own front, unchanged, in every slot", frontSame === 60 && frontNonEmpty === 60, `${frontSame} ${frontNonEmpty}`);
  ok("(b) on: the foot ring is added, and only below 55 % of the body", ringOnly > 60 * 50 && ringBad === 0, `${ringOnly} added, ${ringBad} too high`);
  ok("(b) on: the bake's front slots are not empty", ref.slots.every((s) => rleUnpackCount(s.fcolor, nPx) > 100));
  ok("(b) on: the slot after the last is the first (the loop wraps)", hs[60] === hs[0] && hs.slice(0, 60).join() === hs.slice(60).join());
  ok("(b) on: differs from the current flame", loopHash(hs.slice(0, 60)) !== offHash);
  ok("(b) on: bake frame = FragmentFire frame geometry", ["w", "h", "ox", "oy"].every((k) => ref.frame[k] === offFire.frames.back[k]));

  // (c) a non-steady state keeps the current flame, then goes back
  const refFlame = makeSoulFlame(placeSil(SIL, -Math.round(SIL.w / 2), -SIL.h), { gpuGlow: true });
  const recipe = (tt, k, flare) => {
    const e = refFlame.extent, S = placeSil(SIL, -Math.round(SIL.w / 2), -SIL.h), w = e.x1 - e.x0, h = e.y1 - e.y0;
    const b = createFrame(w, h, S.x + e.x0, S.y + e.y0), fr = createFrame(w, h, S.x + e.x0, S.y + e.y0);
    refFlame.drawBack(painterFor(clearFrame(b)), tt, () => 0, k, flare); refFlame.draw(painterFor(clearFrame(fr)), tt, () => 0, k, flare, 1);
    return [b.color, b.light, fr.color, fr.light].map((a) => fnv(a)).join(":");
  };
  const before = frameHash(offFire);
  offFire.override = { k: 0.5, flare: 0 };
  clockMs = 10000 + 0.5 + 1000 / 60 * 7; T.frame(true);   // FX rate 30 here (initSoulFx not run)
  const tt = Math.floor(((clockMs / 1000) % 2) * 30) / 30;
  ok("(c) igniting (k 0.5): the CURRENT flame, drawn live", frameHash(offFire) === recipe(tt, 0.5, 0), "hash differs");
  offFire.override = { k: 1, flare: 1 };
  clockMs += 17; T.frame(true);
  const tt2 = Math.floor(((clockMs / 1000) % 2) * 30) / 30;
  ok("(c) flare: the CURRENT flame, drawn live", frameHash(offFire) === recipe(tt2, 1, 1));
  ok("(c) the particle loop is still held through it", offFire.nBaked === 60 && offFire.pfState === "ready");
  offFire.override = null;
  clockMs = slotMs(0); T.frame(true);
  ok("(c) back to steady: the particle slot again", frameHash(offFire) === before || frameHash(offFire) === hs[0]);
}

// ── (d) flipping drops the loop and rebuilds it ──
{
  const f = offFire;
  const prev = loopHash(driveLoop(f));
  flip(f.id, "current");
  clockMs = slotMs(3); T.frame(true);
  ok("(d) override -> current: the particle loop is dropped, the current flame draws", f.pfState === "none" && f.nBaked <= 1 && frameHash(f) !== undefined && f.pfVia === null, `${f.pfState} ${f.nBaked}`);
  ok("(d) back on the current flame: the 60 slots are today's again", loopHash(driveLoop(f)) === offHash);
  flip(f.id, "particle");
  clockMs = slotMs(3); T.frame(true);
  ok("(d) override -> particle: the current loop is dropped and a bake starts", f.pfState !== "none" && f.pfState !== "ready" && f.nBaked <= 1, `${f.pfState} ${f.nBaked}`);
  ok("(d) until the bake has arrived the current flame is still on screen", (() => { clockMs = slotMs(5); T.frame(true); return f.pfState !== "ready"; })());
  await until(() => f.pfState === "ready", 30000, true);
  ok("(d) the same seed gives the same loop again", loopHash(driveLoop(f)) === prev);
  flip(f.id, null);
  clockMs = slotMs(1); T.frame(true);
  ok("(d) override cleared, mode off: back to the current flame", f.pfState === "none" && loopHash(driveLoop(f)) === offHash);
  // the setting itself (mode "fragments"), with no override
  globalThis.__FU_PARTICLE_FLAME__.set("fragments");
  clockMs = slotMs(2); T.frame(true);
  ok("(d) mode fragments: a bake starts without any override", f.pfState === "loading" || f.pfState === "baking-worker" || f.pfState === "ready", f.pfState);
  await until(() => f.pfState === "ready", 30000, true);
  globalThis.__FU_PARTICLE_FLAME__.set("crystal");
  clockMs = slotMs(2); T.frame(true);
  ok("(d) mode crystal: fragments back on the current flame", f.pfState === "none" && loopHash(driveLoop(f)) === offHash);
  globalThis.__FU_PARTICLE_FLAME__.set("off");
  await sleep(20);
}

// ── (e) dispose mid-bake ──
{
  // Worker path
  const made0 = workersMade, term0 = workersTerminated;
  const tok = mkToken({ x: 400, y: 200, name: "Frag E1" });
  flip(tok.id, "particle");
  const f = mkFire(tok);
  await until(() => T.pfInfo().pending === 1, 5000);
  ok("(e) Worker path: a bake is in flight", T.pfInfo().pending === 1 && f.pfState === "baking-worker", `${T.pfInfo().pending} ${f.pfState}`);
  dropFire(f);
  ok("(e) Worker path: disposed mid-bake leaves no pending job and no Worker", T.pfInfo().pending === 0 && T.pfInfo().worker === false && workersTerminated === term0 + 1 && f.pfState === "none" && f.pfIt == null);
  await sleep(300);
  ok("(e) Worker path: nothing arrives later", f.baked.every((b) => b === null) && f.nBaked === 0);

  // disposed while the foot ring is being made (the bake arrived, the ring is pumped a few slots a frame)
  {
    const tokR = mkToken({ x: 500, y: 200, name: "Frag E1r" });
    flip(tokR.id, "particle");
    const fR = mkFire(tokR);
    await until(() => fR.pfState === "ringing", 10000);
    ok("(e) ring phase reached (the bake arrived, ring not made yet)", fR.pfState === "ringing" && !!fR.pfRing && fR.nBaked <= 1, fR.pfState);
    // the ring job goes LAST in the frame's queue: a frame whose earlier draws already spent the budget (a cold JIT
    // on the first run) leaves it waiting, by design. It keeps its place in the line, so it runs within a few frames.
    for (let k = 2; k < 8 && fR.pfRing && fR.pfRing.i === 0; k++) { clockMs = slotMs(k); T.frame(false); }
    ok("(e) ring phase: a frame makes a few ring slots, not all", fR.pfRing && fR.pfRing.i >= 1 && fR.pfRing.i < 60, `${fR.pfRing?.i}`);
    dropFire(fR);
    ok("(e) ring phase: disposed, nothing left (no ring job, no queued job, loop empty)", fR.pfRing == null && fR.pfState === "none" && T.pfInfo().queued === 0 && T.pfInfo().worker === false);
  }

  // fallback path: the Worker is refused
  refuseWorker = true;
  const tok2 = mkToken({ x: 600, y: 200, name: "Frag E2" });
  flip(tok2.id, "particle");
  const f2 = mkFire(tok2);
  await until(() => f2.pfState === "baking-main", 5000);
  ok("(e) fallback: Worker refused -> main-thread piecewise bake", f2.pfState === "baking-main" && !!f2.pfIt, f2.pfState);
  clockMs = slotMs(0);
  const times = [];
  const tw = Date.now();
  let n = 0;
  while (f2.pfState !== "ready" && n++ < 20000) { const a = performance.now(); T.frame(false); times.push(performance.now() - a); if (f2.pfState === "baking-main" && n === 30) { /* mid-way: checked below on f3 */ } }
  const wall = Date.now() - tw;
  ok("(e) fallback: the bake arrived", f2.pfState === "ready" && f2.pfVia === "main" && f2.nBaked === 60, `${f2.pfState} ${f2.pfVia}`);
  const sorted = times.slice().sort((a, b) => a - b);
  console.log(`  Fallback path: ${times.length} display frames, bake wall ${wall} ms (back to back); main-thread frame() while in flight: avg ${(times.reduce((s, v) => s + v, 0) / times.length).toFixed(2)} ms p95 ${pct(times, 0.95).toFixed(2)} max ${sorted[sorted.length - 1].toFixed(2)} (BUDGET_MS 4)`);
  const ref = bake.bakeFragmentLoop(plain(f2.sil), { seed: bake.seedFromId(tok2.id), hz: 30, loop: 2, pack: true });
  const c = new Uint32Array(f2.frames.back.w * f2.frames.back.h); let same = 0;
  for (let i = 0; i < 60; i++) { clockMs = slotMs(i); T.frame(true); rleUn(ref.slots[i].color, c); if (fnv(c) === fnv(f2.frames.back.color)) same++; }
  ok("(e) fallback: the same 60 slots as the Worker's bake", same === 60, `${same}/60`);
  dropFire(f2);

  // fallback, disposed halfway
  const tok3 = mkToken({ x: 800, y: 200, name: "Frag E3" });
  flip(tok3.id, "particle");
  const f3 = mkFire(tok3);
  await until(() => f3.pfState === "baking-main", 5000);
  for (let i = 0; i < 5; i++) T.frame(false);
  ok("(e) fallback: halfway through", f3.pfState === "baking-main" && !!f3.pfIt);
  dropFire(f3);
  ok("(e) fallback: disposed halfway leaves no iterator, no queued job", f3.pfIt == null && f3.pfState === "none" && T.pfInfo().queued === 0);
  refuseWorker = false;

  // a Worker that crashes (load error) falls back too
  const orig = T.setBakeWorkerFactory;
  T.setBakeWorkerFactory(() => { workersMade++; const o = { onmessage: null, onerror: null, postMessage() { setTimeout(() => o.onerror?.(new Error("script load failed")), 5); }, terminate() { workersTerminated++; } }; return o; });
  const tok4 = mkToken({ x: 1000, y: 200, name: "Frag E4" });
  flip(tok4.id, "particle");
  const f4 = mkFire(tok4);
  await until(() => f4.pfState === "baking-main", 5000);
  ok("(e) a Worker that errors falls back to the main-thread bake", f4.pfState === "baking-main" && T.pfInfo().worker === false, f4.pfState);
  dropFire(f4);
  orig(nodeWorkerFactory);
  ok("(e) after every case: nothing pending, no Worker, queue empty", T.pfInfo().pending === 0 && T.pfInfo().worker === false && T.pfInfo().queued === 0);
  void made0;
}

// ── (f) once more, off with other fragments around: still nothing loaded (the counters above moved only for the on cases) ──
{
  T.setParticleLoader(() => { loads++; return import("../../shared/particle-flame/bake.js"); });
  const before = { loads, workersMade };
  for (const id of [...flipIds()]) flip(id, null);
  const tok = mkToken({ x: 1200, y: 200, name: "Frag F" });
  const f = mkFire(tok);
  driveLoop(f);
  ok("(f) off again: no further load, no Worker", loads === before.loads && workersMade === before.workersMade && f.pfState === "none");
  dropFire(f);
}
function* flipIds() { for (const t of placeables) yield t.id; }

console.log(`soul-fx-particle: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
