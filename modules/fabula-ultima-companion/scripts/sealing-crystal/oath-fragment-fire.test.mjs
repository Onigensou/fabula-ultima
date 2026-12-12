// The Oath show's particle fragment fire (oath-fragment-fire.js, 2026-12-12), in bare Node with a real worker_threads Worker.
//   node modules/fabula-ultima-companion/scripts/sealing-crystal/oath-fragment-fire.test.mjs
//   (a) the Worker's foot ring (flame-bake-worker opts.ring -> bake-ring.js) gives the SAME slots as the runtime's
//       main-thread pfRingPump steps on the same bake (so a hero's loop is a real fragment's fire)
//   (b) the transition's prepare asks for the four heroes' loops first, in the Worker; they arrive ready (from "prepare")
//   (c) the show's start asks again: loops already baked are kept (no new bake)
//   (d) not ready: while baking / when the Worker cannot start, no loop (the caller falls back) and the reason says why
//   (e) switch off: nothing asked, no Worker
//   (f) a view uploads only when its slot changes; the body sprite sits between back and front
import { Worker as NodeWorker } from "node:worker_threads";
import { createFrame, clearFrame, painterFor } from "../battle-director/pixel-entrance/pixelfx/core/index.js";
import { makeSil, placeSil, makeSoulFlame } from "../conflict-event/soul-fx/soul-fx-lib.js";
import { bakeFragmentLoop, ringIntoFront, rlePack, rleUnpack } from "../shared/particle-flame/bake.js";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cond, ms = 30000) { const t0 = Date.now(); while (!cond() && Date.now() - t0 < ms) await sleep(10); return cond(); }

// ── stubs ──
globalThis.Hooks = { on() { return 1; }, once() {}, off() {}, callAll() {} };
class Pt { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y = x) { this.x = x; this.y = y; } }
class DO {
  constructor() { this.position = new Pt(); this.scale = new Pt(1, 1); this.anchor = new Pt(); this.visible = true; this.alpha = 1; this.parent = null; this.children = []; this.destroyed = false; }
  addChild(...cs) { for (const c of cs) { c.parent?.removeChild?.(c); c.parent = this; this.children.push(c); } return cs[0]; }
  addChildAt(c, i) { c.parent?.removeChild?.(c); c.parent = this; this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; return c; }
  getChildIndex(c) { return this.children.indexOf(c); }
  destroy(o) { this.destroyed = true; if (o?.children) for (const c of [...this.children]) c.destroy?.(o); this.children = []; }
}
let updates = 0;
class Texture { constructor() { this.baseTexture = { resource: { update() { updates++; } } }; } static fromBuffer() { return new Texture(); } static from() { return new Texture(); } destroy() {} }
class Sprite extends DO { constructor(t) { super(); this.texture = t; } }
globalThis.PIXI = new Proxy({ Container: DO, Sprite, Point: Pt, Texture, Rectangle: class {}, SCALE_MODES: { NEAREST: 0 }, BLEND_MODES: { ADD: 1 }, ALPHA_MODES: { UNPACK: 0 }, UPDATE_PRIORITY: { LOW: -25 },
  Ticker: { shared: { add() {}, remove() {} } }, ColorMatrixFilter: class {} }, { get: (t, k) => (k in t ? t[k] : class {}) });
// a hero's art: the stand-in body below, read back by captureArt's canvas
const BW = 40, BH = 72;
function bodyMask(w, h) {
  const m = new Uint8Array(w * h), inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x / w) * 64, v = (y / h) * 142;
    if (inE(u, v, 32, 26, 15, 16) || inE(u, v, 32, 72, 17, 30) || inE(u, v, 13, 70, 5, 22) || inE(u, v, 51, 70, 5, 22) || inE(u, v, 25, 115, 6, 26) || inE(u, v, 39, 115, 6, 26)) m[y * w + x] = 1;
  }
  return m;
}
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext() {
  const cv = this;
  return { translate() {}, scale() {}, drawImage() {}, putImageData() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x, y, w, h) => { const m = bodyMask(w, h), d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) if (m[i]) { d[i * 4] = 120; d[i * 4 + 1] = 90; d[i * 4 + 2] = 60; d[i * 4 + 3] = 255; } return { data: d }; } };
  void cv;
} }), body: { appendChild() {} } };
const placeables = [];
const hero = (id, name, x) => ({ id, name, destroyed: false, visible: true, actor: { name, type: "character", hasPlayerOwner: true, uuid: `Actor.${id}` },
  document: { flags: {}, texture: { src: `${name}.png` }, hidden: false }, center: { x: x + BW / 2, y: 100 + BH / 2 }, w: BW, h: BH,
  mesh: { destroyed: false, scale: { x: 1 }, texture: { baseTexture: { resource: { source: { naturalWidth: BW, naturalHeight: BH, src: `${name}.png` } } } }, getBounds: () => ({ x, y: 100, width: BW, height: BH }) } });
placeables.push(hero("hHina000000000001", "Hina", 0), hero("hKeren00000000002", "Keren", 60), hero("hBlanche000000003", "Blanche", 120), hero("hZarg000000000004", "Zarg", 180));
globalThis.canvas = { ready: true, scene: { id: "scene", flags: {} }, stage: { scale: { x: 1 }, worldTransform: { apply: (p) => p, applyInverse: (p) => p } },
  primary: Object.assign(new DO(), { worldTransform: { applyInverse: (p) => new Pt(p.x, p.y) } }), app: { renderer: { resolution: 1 }, stage: new DO() },
  tokens: { placeables, get: (id) => placeables.find((t) => t.id === id) ?? null } };
globalThis.game = { settings: { get: () => null }, user: { isGM: true }, modules: { get: () => null }, time: { serverTime: Date.now() } };
globalThis.foundry = { utils: { randomID: () => "x" } };
globalThis.fetch = async () => { throw new Error("no network in a test"); };

// the fragments' Worker, made by the test (the runtime's own factory makes a browser Worker)
const rt = await import("../conflict-event/soul-fx/soul-fx-runtime.js");
let workersMade = 0, refuse = false;
rt.__soulFxTest.setBakeWorkerFactory(() => {
  workersMade++;
  if (refuse) throw new Error("no Worker here");
  const w = new NodeWorker(new URL("../shared/particle-flame/flame-bake-worker.js", import.meta.url));
  const o = { onmessage: null, onerror: null, postMessage: (m, t) => w.postMessage(m, t), terminate: () => w.terminate() };
  w.on("message", (d) => o.onmessage?.({ data: d })); w.on("error", (e) => o.onerror?.(e));
  return o;
});
const OF = await import("./oath-fragment-fire.js");
const show = await import("./nidhogg-oath-show.js");
show.initNidhoggOath();
const TRIAL = globalThis.__FU_PARTICLE_FLAME__;

// ── (a) the Worker's ring = the runtime's main-thread ring steps ──
{
  const m = bodyMask(BW, BH), S0 = makeSil({ x: 0, y: 0, w: BW, h: BH, mask: m }), S = placeSil(S0, -Math.round(BW / 2), -BH);
  const opts = { seed: 1234, hz: 30, loop: 2, pack: true };
  const w = new NodeWorker(new URL("../shared/particle-flame/flame-bake-worker.js", import.meta.url));
  const d = await new Promise((res) => { w.once("message", res); w.postMessage({ id: 1, sil: { x: S.x, y: S.y, w: S.w, h: S.h, mask: S.mask.slice() }, opts: { ...opts, ring: true } }); });
  await w.terminate();
  // the runtime's steps (FragmentFire.assemble + pfInstall + pfRingPump), on the main thread
  const ref = bakeFragmentLoop(S, opts), flame = makeSoulFlame(S, { gpuGlow: true }), e = flame.extent;
  const fb = { w: e.x1 - e.x0, h: e.y1 - e.y0, ox: S.x + e.x0, oy: S.y + e.y0 }, scratch = createFrame(fb.w, fb.h, fb.ox, fb.oy), tmp = new Uint32Array(fb.w * fb.h);
  for (let i = 0; i < ref.slots.length; i++) {
    const sl = ref.slots[i];
    clearFrame(scratch); flame.draw(painterFor(scratch), i / 30, () => 0, 1, 0, 1);
    if (sl.fcolor) rleUnpack(sl.fcolor, tmp); else tmp.fill(0);
    ringIntoFront(S, fb, scratch.color, tmp); sl.fcolor = rlePack(tmp);
  }
  const eq = (a, b) => a.length === b.length && a.every((v, k) => v === b[k]);
  let same = 0;
  for (let i = 0; i < ref.slots.length; i++) if (eq(d.slots[i].color, ref.slots[i].color) && eq(d.slots[i].fcolor, ref.slots[i].fcolor)) same++;
  ok("(a) worker reply has the ring", d.ring === true && d.stats.ringPx > 0, JSON.stringify({ ring: d.ring, px: d.stats?.ringPx, err: d.error }));
  ok("(a) worker frame = the flame's frame", d.frame.w === fb.w && d.frame.h === fb.h && d.frame.ox === fb.ox && d.frame.oy === fb.oy);
  ok("(a) all 60 slots identical to the runtime's main-thread ring", same === 60, `${same}/60`);
  console.log(`  ring in the Worker: bake ${Math.round(d.stats.ms)} ms + ring ${Math.round(d.stats.ringMs)} ms (${BW}x${BH} body)`);
}

// ── (e) off: nothing asked ──
TRIAL.set("off");
ok("(e) off: no request", OF.requestOathFires(placeables, "show") === 0 && OF.oathFireStatus().length === 0 && workersMade === 0);
ok("(e) off: why = off", OF.oathFireWhy(placeables[0].id) === "off");

// ── (b) the prepare asks first, in the Worker ──
TRIAL.set("both");
const rel = show.prepareNidhoggOath({ delayS: 0, bossTokenId: "dragon", coreTokenId: "core" });
await until(() => OF.oathFireStatus().length === 4, 5000);
const st0 = OF.oathFireStatus();
ok("(b) prepare asked the four heroes", st0.length === 4 && st0.every((e) => e.from === "prepare"), JSON.stringify(st0.map((e) => [e.name, e.state, e.from])));
ok("(b) prepare: the fires task runs first", globalThis.__FU_NIDHOGG_OATH__.prepared().job?.done?.[0]?.[0] === "fires", JSON.stringify(globalThis.__FU_NIDHOGG_OATH__.prepared().job?.done));
// (d) while baking: no loop, the reason is "baking"
const firstId = placeables[0].id;
ok("(d) baking: no loop yet, why = baking", OF.oathFireLoop(firstId) === null && OF.oathFireWhy(firstId) === "baking", OF.oathFireWhy(firstId));
await until(() => OF.oathFireStatus().every((e) => e.state !== "baking"), 60000);
const st1 = OF.oathFireStatus();
ok("(b) all four ready", st1.every((e) => e.state === "ready"), JSON.stringify(st1.map((e) => [e.name, e.state, e.err])));
const L0 = OF.oathFireLoop(firstId);
ok("(b) loop: 60 slots, ring merged, body pixels kept", L0 && L0.N === 60 && L0.slots.length === 60 && st1[0].stats.ringPx > 0 && !!L0.sil.pixels, JSON.stringify(st1[0].stats));
ok("(b) loops differ per hero (seeded by token id)", OF.oathFireLoop(placeables[1].id)?.slots[0][0].length !== L0?.slots[0][0].length || OF.seedOf(placeables[0].id) !== OF.seedOf(placeables[1].id));
console.log(`  prepare -> ready: ${st1.map((e) => `${e.name} ${e.ms} ms (bake ${e.stats?.bakeMs} + ring ${e.stats?.ringMs})`).join(", ")}`);

// ── (c) the show's start asks again: kept ──
const made = workersMade, before = OF.__oathFireTest.loops.get(firstId);
OF.requestOathFires(placeables, "show");
ok("(c) show start keeps the baked loops (no new bake)", OF.__oathFireTest.loops.get(firstId) === before && OF.oathFireStatus().every((e) => e.state === "ready" && e.from === "prepare") && workersMade === made);

// ── (f) a view: uploads per slot change only; body between back and front ──
{
  updates = 0;
  const v = new OF.OathFireView(L0, { body: true, phase: 7, half: true });
  v.set(0.001, 10, 20, 2, 2, 1); const u1 = updates;
  v.set(0.002, 10, 20, 2, 2, 1); const u2 = updates;
  v.set(0.5, 10, 20, 2, 2, 1); const u3 = updates;
  ok("(f) one upload set per slot change", u1 > 0 && u2 === u1 && u3 > u2, `${u1} ${u2} ${u3}`);
  ok("(f) body sprite last in the back layer, front layer separate", v.back.children.at(-1) === v.bodySp && v.front.children.length >= 1 && v.back.visible && v.front.position.x === 10 && v.front.scale.x === 2);
  ok("(f) half + phase shift the slot", v.slot === (Math.floor((0.5 + 0.5 / 30) * 30) + 7) % 60, `${v.slot}`);
  // oath-v5-fix: the allocation-free unpack gives the bake's own pixels
  const ref = new Uint32Array(v.ff.color.length); rleUnpack(L0.slots[v.slot][2], ref);
  ok("(f) unpacked front = rleUnpack of the slot", ref.every((x, k) => x === v.ff.color[k]));
  v.destroy();
}

// ── (g) oath-v5-fix: a view on another fire's clock; primed = uploaded ahead and on each slot change ──
{
  let slotNow = 13, binds = 0;
  const R = { texture: { bind: () => { binds++; } } };
  const v = new OF.OathFireView(L0, { clock: () => slotNow, phase: 7, half: true });
  ok("(g) prime binds the view's textures once each", v.prime(R, 0) && binds === v.sp.filter(Boolean).length && v.slot === 13, `${binds} ${v.slot}`);
  const b0 = binds;
  v.set(5.123, 0, 0, 1, 1, 1);
  ok("(g) the clock, not the show time, picks the slot (phase / half ignored)", v.slot === 13 && binds === b0);
  slotNow = 14; v.set(5.124, 0, 0, 1, 1, 0);
  ok("(g) a slot change uploads at once (even drawn at alpha 0)", v.slot === 14 && binds === b0 + v.sp.filter(Boolean).length);
  v.destroy();
}

// ── (d) not ready: the Worker cannot start -> failed, no loop, the reason given ──
rel();   // the prepare's release: in-flight bakes stop, baked loops stay
ok("(d) release keeps baked loops", OF.oathFireLoop(firstId) !== null);
OF.releaseOathFires();
ok("(d) release(all) forgets them", OF.oathFireLoop(firstId) === null && OF.oathFireWhy(firstId) === "none");
refuse = true;
OF.requestOathFires([placeables[0]], "show");
ok("(d) no Worker: failed, no loop, why says so", OF.oathFireLoop(firstId) === null && /^failed: worker/.test(OF.oathFireWhy(firstId)), OF.oathFireWhy(firstId));
refuse = false;
OF.releaseOathFires();

// ── (g) findOathHeroes never takes a Soul Fragment token for a hero (nor as a spare) ──
{
  const NSID = "fabula-ultima-companion";
  const tk = (id, name, frag, extra = {}) => ({ id, name, destroyed: false, actor: { name, type: "character", hasPlayerOwner: true, ...extra }, document: { flags: frag ? { [NSID]: { soulFragment: true } } : {} } });
  const real = tk("r", "Hina"), fragHina = tk("f1", "Hina", true), fragSpare = tk("f2", "Somebody", true), spare = tk("s", "Somebody Else");
  const saved = globalThis.canvas;
  globalThis.canvas = { tokens: { placeables: [fragHina, real, fragSpare, spare] } };
  const r = show.findOathHeroes("dragon", "crystal");
  const ids = r.heroes.filter(Boolean).map((t) => t.id);
  ok("(g) fragment is not matched as the named hero", !ids.includes("f1") && ids.includes("r"), ids.join());
  ok("(g) fragment is not a spare hero", !ids.includes("f2") && ids.includes("s"), ids.join());
  globalThis.canvas = saved;
}

console.log(`oath-fragment-fire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
