// Soul-flame uploads (soul-fx-upload.js, 2026-12-13 soul-flame-upload), in bare Node with a fake PIXI + a fake WebGL2
// texture store that applies every texImage2D / texSubImage2D (row length, skips, UNPACK_PREMULTIPLY_ALPHA) to bytes.
//   node modules/fabula-ultima-companion/scripts/conflict-event/soul-fx/soul-fx-upload.test.mjs
//   (a) premulWord = the crystal painter's premultiply, word for word
//   (b) pmaOf: the premultiplied copy unpacks to premultiply(straight); its box holds every pixel (tight when no run wraps)
//   (c) a REAL fragment loop (bakeFragmentLoop) replayed through every slot, jumps, live straight frames and the legacy
//       switch flipped mid-run: after every step the GPU texture = premultiply(the straight slot) byte for byte, and
//       the CPU buffer holds exactly the slot (premultiplied on the new path, straight on the legacy one)
//   (d) bytes: the new path uploads less than the legacy one, and nothing for empty -> empty
//   (e) no real BufferResource (node stubs): the old fromBuffer texture and the old whole-buffer update
import { premultiply } from "../../sealing-crystal/crystal-painter.js";
import { makeSil, placeSil } from "./soul-fx-lib.js";
import { bakeFragmentLoop, rlePack, rleUnpack } from "../../shared/particle-flame/bake.js";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) pass++; else { fail++; console.error(`FAIL ${name} ${extra}`); } };

// ── fake PIXI (the parts BufferResource / BaseTexture / TextureSystem use) ──
const ALPHA_MODES = { NPM: 0, UNPACK: 1, PMA: 2 };
class Resource { constructor(w, h) { this.width = w; this.height = h; this.bt = null; this.updates = 0; } update() { this.updates++; if (this.bt) this.bt.dirtyId++; } }
class BufferResource extends Resource {
  constructor(data, { width, height } = {}) { super(width, height); this.data = data; this.unpackAlignment = 4; }
  upload(renderer, bt, gt) {   // PIXI 7.4 BufferResource.upload
    const gl = renderer.gl, W = bt.realWidth, H = bt.realHeight;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, this.unpackAlignment); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, bt.alphaMode === ALPHA_MODES.UNPACK);
    if (gt.width === W && gt.height === H) gl.texSubImage2D(bt.target, 0, 0, 0, W, H, bt.format, gt.type, this.data);
    else { gt.width = W; gt.height = H; gl.texImage2D(bt.target, 0, 0, W, H, 0, bt.format, gt.type, this.data); }
    return true;
  }
}
class BaseTexture { constructor(res, o = {}) { this.resource = res; res.bt = this; this.alphaMode = o.alphaMode ?? 0; this.realWidth = res.width; this.realHeight = res.height; this.dirtyId = 0; this.target = 3553; this.format = 6408; this.gl = { width: 0, height: 0, type: 5121, dirtyId: -1 }; } }
class Texture { constructor(bt) { this.baseTexture = bt; } static fromBuffer(u8, w, h, o) { return new Texture(new BaseTexture(new BufferResource(u8, { width: w, height: h }), o)); } }
class Sprite { constructor(t) { this.texture = t; this.visible = true; } }
globalThis.PIXI = { BufferResource, BaseTexture, Texture, Sprite, ALPHA_MODES, SCALE_MODES: { NEAREST: 0 } };

// a WebGL2 context holding one texture's bytes; premultiplies like crystal-painter (= the GPU unpack, near enough)
function fakeGL() {
  const gl = { UNPACK_ALIGNMENT: 1, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 2, UNPACK_ROW_LENGTH: 3, UNPACK_SKIP_PIXELS: 4, UNPACK_SKIP_ROWS: 5, st: {}, tex: null, W: 0, bytes: 0, calls: 0 };
  gl.pixelStorei = (k, v) => { gl.st[k] = v; };
  const put = (x, y, w, h, data) => {
    const rl = gl.st[gl.UNPACK_ROW_LENGTH] || w, sp = gl.st[gl.UNPACK_SKIP_PIXELS] || 0, sr = gl.st[gl.UNPACK_SKIP_ROWS] || 0, pm = !!gl.st[gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const s = ((sr + j) * rl + sp + i) * 4, d = ((y + j) * gl.W + x + i) * 4, a = data[s + 3];
      for (let c = 0; c < 3; c++) gl.tex[d + c] = pm ? (a === 255 ? data[s + c] : a === 0 ? 0 : (data[s + c] * a + 127) / 255 | 0) : data[s + c];
      gl.tex[d + 3] = pm && a === 0 ? 0 : a;
    }
    gl.bytes += w * h * 4; gl.calls++;
  };
  gl.texImage2D = (t, l, f, w, h, b, fmt, ty, data) => { gl.tex = new Uint8Array(w * h * 4); gl.W = w; put(0, 0, w, h, data); };
  gl.texSubImage2D = (t, l, x, y, w, h, fmt, ty, data) => put(x, y, w, h, data);
  return gl;
}
// TextureSystem.bind: upload when dirty
function bind(sprite, gl) {
  const bt = sprite.texture.baseTexture, gt = bt.gl;
  if (gt.dirtyId === bt.dirtyId) return;
  bt.resource.upload({ gl, context: { webGLVersion: 2 } }, bt, gt);
  gt.dirtyId = bt.dirtyId;
}

const U = await import("./soul-fx-upload.js");

// ── (a) premulWord = crystal-painter premultiply ──
{
  const N = 20000, src = new Uint32Array(N), dst = new Uint32Array(N);
  let s = 12345;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  for (let i = 0; i < N; i++) { const a = [0, 255, rnd() & 255][i % 3]; src[i] = ((a << 24) | (rnd() & 0xffffff)) >>> 0; if (i % 7 === 0) src[i] = 0; }
  premultiply(src, dst, N, 1);
  let same = 0;
  for (let i = 0; i < N; i++) if (U.premulWord(src[i]) === dst[i]) same++;
  ok("(a) premulWord = crystal premultiply", same === N, `${same}/${N}`);
}

// ── a real fragment loop ──
const BW = 120, BH = 180;
function bodyMask(w, h) {
  const m = new Uint8Array(w * h), inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x / w) * 64, v = (y / h) * 142;
    if (inE(u, v, 32, 26, 15, 16) || inE(u, v, 32, 72, 17, 30) || inE(u, v, 13, 70, 5, 22) || inE(u, v, 51, 70, 5, 22) || inE(u, v, 25, 115, 6, 26) || inE(u, v, 39, 115, 6, 26)) m[y * w + x] = 1;
  }
  return m;
}
const S = placeSil(makeSil({ x: 0, y: 0, w: BW, h: BH, mask: bodyMask(BW, BH) }), -Math.round(BW / 2), -BH);
const t0 = Date.now();
const bk = bakeFragmentLoop(S, { seed: 4321, hz: 30, loop: 2, pack: true });
const W = bk.frame.w, H = bk.frame.h, NS = bk.slots.length;
const emptyPack = rlePack(new Uint32Array(W * H));
const slots = bk.slots.map((s) => [s.color, s.light ?? emptyPack, s.fcolor ?? emptyPack, s.flight ?? emptyPack]);
console.log(`  bake: ${NS} slots, frame ${W}x${H}, ${Date.now() - t0} ms`);
ok("(c) a real loop", NS === 60 && W > 0 && H > 0, `${NS} ${W}x${H}`);

// ── (b) pmaOf ──
{
  let good = 0, boxOk = 0, wraps = 0, area = 0;
  const a = new Uint32Array(W * H), b = new Uint32Array(W * H), c = new Uint32Array(W * H);
  for (const e of slots) for (const k of [0, 2]) {
    rleUnpack(e[k], a); premultiply(a, b, W, H);
    const p = U.pmaOf(e[k], W);
    rleUnpack(p.rle, c);
    if (c.every((v, i) => v === b[i])) good++;
    const tight = premultiply(a, new Uint32Array(W * H), W, H);
    const bx = p.box;
    const holds = !tight ? bx === null : !!bx && bx[0] <= tight[0] && bx[1] <= tight[1] && bx[2] >= tight[2] && bx[3] >= tight[3];
    if (holds) boxOk++;
    if (tight && bx && (bx[0] !== tight[0] || bx[2] !== tight[2])) wraps++;
    if (bx) area += (bx[2] - bx[0] + 1) * (bx[3] - bx[1] + 1);
    ok("(b) cached per array", U.pmaOf(e[k], W) === p);
  }
  ok("(b) pma copy unpacks to premultiply(straight)", good === NS * 2, `${good}/${NS * 2}`);
  ok("(b) box holds every pixel", boxOk === NS * 2, `${boxOk}/${NS * 2}`);
  console.log(`  boxes: mean ${(100 * area / (NS * 2) / (W * H)).toFixed(1)}% of the frame, ${wraps} widened by a wrapping run`);
  const straightB = slots.reduce((n, e) => n + e[0].byteLength + e[2].byteLength, 0);
  console.log(`  RAM: colour packs ${(straightB / 1048576).toFixed(2)} MB straight, +${(U.pmaBytesMade() / 1048576).toFixed(2)} MB premultiplied copies`);
}

// ── (c) + (d) replay: GPU texture = premultiply(slot) after every step ──
{
  const buf = new Uint32Array(W * H), sp = new Sprite(U.flameTexture(buf, W, H)), gl = fakeGL();
  ok("(c) flame texture is the sub-rect one", sp.texture.baseTexture.resource.flameFx === true);
  const want = new Uint32Array(W * H), tmp = new Uint32Array(W * H);
  let steps = 0, gpuOk = 0, cpuOk = 0, legacySteps = 0, bytesNew = 0, bytesLegacy = 0, nNew = 0, nLegacy = 0;
  const check = (straight, legacy) => {
    bind(sp, gl); steps++;
    premultiply(straight, want, W, H);
    const tex = new Uint32Array(gl.tex.buffer);
    if (tex.every((v, i) => v === want[i])) gpuOk++; else console.error(`  step ${steps} (${legacy ? "legacy" : "new"}) gpu differs`);
    if ((legacy ? straight : want).every((v, i) => v === buf[i])) cpuOk++;
  };
  const step = (slot, legacy) => {
    if (legacy) globalThis.__ONI_FLAME_UPLOAD = "legacy"; else delete globalThis.__ONI_FLAME_UPLOAD;
    const b0 = gl.bytes;
    U.flameReplay(sp, buf, slots[slot][0], W);
    rleUnpack(slots[slot][0], tmp);
    check(tmp, legacy);
    if (legacy) { bytesLegacy += gl.bytes - b0; nLegacy++; legacySteps++; } else { bytesNew += gl.bytes - b0; nNew++; }
  };
  for (let r = 0; r < 2; r++) for (let i = 0; i < NS; i++) step(i, false);
  const newPerSlot = bytesNew / nNew;
  for (let i = 0; i < NS; i++) step(i, true);
  const legacyPerSlot = bytesLegacy / nLegacy;
  for (let i = 0; i < NS; i++) step(i, i % 9 === 4);                            // the switch flipped mid-run
  for (let i = 0; i < 40; i++) step((i * 37 + 11) % NS, false);                // jumps (a phase change, a skipped slot)
  // a live (straight) frame in between, then back to the replay
  { delete globalThis.__ONI_FLAME_UPLOAD; const live = new Uint32Array(W * H); for (let i = 0; i < live.length; i += 3) live[i] = 0x80ff40a0; buf.set(live); U.flameUploadStraight(sp); check(live, true); }
  for (let i = 0; i < NS; i++) step(i, false);
  ok("(c) GPU texture = premultiply(slot) at every step", gpuOk === steps, `${gpuOk}/${steps}`);
  ok("(c) CPU buffer = the slot at every step", cpuOk === steps, `${cpuOk}/${steps}`);
  ok("(c) legacy steps ran", legacySteps > NS);
  ok("(d) new path uploads less than legacy", newPerSlot < legacyPerSlot, `${newPerSlot} vs ${legacyPerSlot}`);
  console.log(`  upload bytes per slot (back colour layer): new ${(newPerSlot / 1024).toFixed(0)} KB vs legacy ${(legacyPerSlot / 1024).toFixed(0)} KB (${(100 * newPerSlot / legacyPerSlot).toFixed(0)}%)`);
  delete globalThis.__ONI_FLAME_UPLOAD;
}
// empty -> empty: no update at all; empty after a slot: the old box cleared
{
  const buf = new Uint32Array(W * H), sp = new Sprite(U.flameTexture(buf, W, H)), gl = fakeGL(), res = sp.texture.baseTexture.resource;
  U.flameReplay(sp, buf, slots[0][0], W); bind(sp, gl);
  U.flameReplay(sp, buf, emptyPack, W); bind(sp, gl);
  ok("(d) slot -> empty clears the buffer", buf.every((v) => v === 0));
  ok("(d) slot -> empty clears the texture", gl.tex.every((v) => v === 0));
  const u0 = res.updates, c0 = gl.calls;
  ok("(d) empty -> empty asks nothing", U.flameReplay(sp, buf, emptyPack, W) === false && res.updates === u0);
  bind(sp, gl);
  ok("(d) empty -> empty uploads nothing", gl.calls === c0);
}

// ── (e) node stubs: no real BufferResource ──
{
  let updates = 0;
  class StubTex { constructor() { this.baseTexture = { resource: { update() { updates++; } } }; } static fromBuffer() { return new StubTex(); } }
  const keep = globalThis.PIXI;
  globalThis.PIXI = new Proxy({ Texture: StubTex, Sprite, SCALE_MODES: { NEAREST: 0 }, ALPHA_MODES: { UNPACK: 1 } }, { get: (t, k) => (k in t ? t[k] : class {}) });
  const buf = new Uint32Array(W * H), sp = new Sprite(U.flameTexture(buf, W, H));
  ok("(e) stub: the old fromBuffer texture", sp.texture instanceof StubTex);
  const r = U.flameReplay(sp, buf, slots[3][0], W), want = new Uint32Array(W * H);
  rleUnpack(slots[3][0], want);
  ok("(e) stub: straight unpack + one update", r === true && updates === 1 && buf.every((v, i) => v === want[i]));
  ok("(e) stub: an empty slot still updates (old behaviour)", U.flameReplay(sp, buf, emptyPack, W) === true && updates === 2);
  globalThis.PIXI = keep;
}

console.log(`soul-fx-upload: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
