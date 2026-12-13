// ============================================================================
// Oath of Servitude: the ORB DASH host (oath-dash-flame-plan.md WP5 = the old oath-dash-port-plan.md WP4, two roles).
// Show time 3.0 to ~9.4: the approved orb lab dash (oath-orb-scene.js camera + paths, oath-dash-painter.js field and
// streaks, oath-dash-flame.js particle flame) drawn as three buffer sprites over the real game, plus two CARDS (PIXI
// meshes of snapshots of the real view: the dragon at 4.485, the party at 5.6) seen through the dash camera, so the
// hand-off at 4.485 (live -> card) and at 7.31 (card -> live) is invisible. (oath-hit-backdrop, 2026-12-12) The party card
// is CUT OUT (a difference matte of two snapshots, the backdrop plated black then white: only the heroes, no cave, no
// border), and the back's last frame is kept as a still field (takeField) that the show lays under the live heroes 7.31-10.4.
//
//   const d = new OathDash({ rig, back, front })           back / front: containers in oath-fx.js's layer order
//   d.start(geo)        show start: the Worker lanes, their JIT warm-up on a stand-in geo (real clock only)
//   d.configure(geo)    the real fit (fragments at 3.0 + the PREDICTED party shot): every lane and the main thread fit it
//   d.frame(D, ctx)     every show step: rig = sim + draw synchronously at D; real clock = the two-lane pipeline
//   d.dashT             the show time of the frame on screen (null before the first): cards, hits and shake read it
//   d.cardMap(x, y)     a real party-shot point -> where the party card shows it now (null when the card is off)
//   d.shakePx(t)        the dash camera's shake at show time t, in screen px (the live view takes it from 7.0)
//   d.status(), d.drop()
// Pipeline (real clock): the sim lane is asked for scene time D + 2/60, the draw lane for the newest snapshot's time (about
// D + 1/60); the newest drawn frame is shown and dashT = its time. One request in flight per lane.
// ============================================================================

import { warn } from "../battle-director/logger.js";
import { channel, channelMode, holdLane, laneCount, bufferSprite, takeFrame } from "./crystal-host-lib.js";
import { makeOathDashRole, SHOW_T0, DASH_PX, DASH_SEED } from "./oath-dash-roles.js";
import { fitDash } from "./oath-dash-fit.js";
import { createScene, T_GO, T_CAM_END, FRZ, HIT_W } from "./oath-orb-scene.js";

export const DASH_SHOW = Object.freeze({
  start: 3.0,                              // scene t0 -0.8
  backOn: SHOW_T0 + T_GO,                  // 4.485: the dash camera starts; the dragon card + the opaque back
  backOff: SHOW_T0 + T_CAM_END + FRZ,      // 7.31: the camera at rest; the party card = the live view
  absorbed: SHOW_T0 + HIT_W[3] + 0.3 + FRZ, // 7.63: the last orb absorbed
  end: 10.4,                               // black: dropped at the latest here
});
const FDT = 1 / 60;
const FEATHER = 0.12;                      // card edge feather, x the screen width (WP5: invented)
const GX = 16, GY = 9;                     // card mesh grid
let _uid = 0;

const incl = (r) => (r && r[2] > r[0] && r[3] > r[1] ? [r[0], r[1], r[2] - 1, r[3] - 1] : null);
const stats = (a) => { if (!a.length) return null; const v = [...a].sort((p, q) => p - q); return { n: v.length, avg: +(v.reduce((p, q) => p + q, 0) / v.length).toFixed(2), p95: +v[Math.floor(v.length * 0.95)].toFixed(2), worst: +v[v.length - 1].toFixed(2) }; };
const push = (a, x, cap = 1200) => { a.push(x); if (a.length > cap) a.shift(); };

/* ── the card: a snapshot of the real view on a 3D plane of the dash world ── */

const CARD_VERT = `
attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform mat3 uTextureMatrix;
varying vec2 vTextureCoord;
varying vec2 vUv;
void main(void) {
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
  vTextureCoord = (uTextureMatrix * vec3(aTextureCoord, 1.0)).xy;
  vUv = aTextureCoord;
}`;
const CARD_FRAG = `
varying vec2 vTextureCoord;
varying vec2 vUv;
uniform sampler2D uSampler;
uniform sampler2D uMatte;  // (oath-hit-backdrop) the same view over a WHITE backdrop plate; uSampler is it over BLACK
uniform float uKey;        // 1 = cut out: only what stands over the backdrop (the heroes), 0 = the whole picture
uniform float uRef;        // what the white plate came out as (the scene's light dims it, 224/255 measured): full see-through
uniform vec4 uColor;
uniform vec4 uFeather;   // feather width in uv per edge: left, right, top, bottom (0 = a hard edge)
float rampE(float x, float w) { return w > 0.0 ? clamp(x / w, 0.0, 1.0) : 1.0; }
void main(void) {
  float f = rampE(vUv.x, uFeather.x) * rampE(1.0 - vUv.x, uFeather.y) * rampE(vUv.y, uFeather.z) * rampE(1.0 - vUv.y, uFeather.w);
  f = f * f * (3.0 - 2.0 * f);
  vec4 c = texture2D(uSampler, vTextureCoord);
  if (uKey > 0.5) {
    // difference matte: over black the colour is already premultiplied; the backdrop shows through by (white - black)
    vec3 d = texture2D(uMatte, vTextureCoord).rgb - c.rgb;
    float a = clamp(1.0 - max(d.r, max(d.g, d.b)) / uRef, 0.0, 1.0);
    c = vec4(min(c.rgb, vec3(a)), a);
  }
  gl_FragColor = c * uColor * f;
}`;

class Card {
  constructor(parent, name) {
    this.name = name;
    const nv = (GX + 1) * (GY + 1);
    this.pos = new Float32Array(nv * 2);
    const uv = new Float32Array(nv * 2), idx = new Uint16Array(GX * GY * 6);
    for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) { const k = j * (GX + 1) + i; uv[k * 2] = i / GX; uv[k * 2 + 1] = j / GY; }
    let q = 0;
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const a = j * (GX + 1) + i, b = a + 1, c = a + GX + 1, d = c + 1;
      idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
    }
    this.geom = new PIXI.MeshGeometry(this.pos, uv, idx);
    this.mat = new PIXI.MeshMaterial(PIXI.Texture.EMPTY, { program: PIXI.Program.from(CARD_VERT, CARD_FRAG), uniforms: { uFeather: new Float32Array(4), uMatte: PIXI.Texture.WHITE, uKey: 0, uRef: 1 } });
    this.mesh = new PIXI.Mesh(this.geom, this.mat);
    this.mesh.name = `fud-oath-dash:card-${name}`;
    this.mesh.eventMode = "none";
    this.mesh.visible = false;
    parent.addChild(this.mesh);
    this.world = null;      // world points of the grid (lab space)
    this.tex = null;
    this.behind = 0; this.shown = 0;
    this.q = {};
  }
  setWorld(fit) {
    const nv = (GX + 1) * (GY + 1), w = new Float64Array(nv * 3);
    for (let j = 0; j <= GY; j++) for (let i = 0; i <= GX; i++) {
      const k = j * (GX + 1) + i, p = fit.cardPoint(this.name, (i / GX) * fit.W, (j / GY) * fit.H);
      if (!p) { this.world = null; return; }
      w[k * 3] = p[0]; w[k * 3 + 1] = p[1]; w[k * 3 + 2] = p[2];
    }
    this.world = w;
  }
  setTexture(tex) { if (tex && tex !== this.tex) { this.tex = tex; this.mat.texture = tex; } }
  /** (oath-hit-backdrop) The same view over a white backdrop plate: the card shows only what stands over it (no border). */
  setMatte(tex, ref = 1) { if (tex && tex !== this.matte) { this.matte = tex; this.mat.uniforms.uMatte = tex; this.mat.uniforms.uKey = 1; this.mat.uniforms.uRef = Math.max(0.2, Math.min(1, ref)); } }
  /** Project through cam (scene camAt at screen size); false = not drawn this frame. */
  update(scene, cam, W, H, mirror, on) {
    const m = this.mesh;
    if (!on || !this.world || !this.tex) { m.visible = false; return false; }
    const P = this.pos, w = this.world, q = this.q, nv = (GX + 1) * (GY + 1);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = 0; k < nv; k++) {
      if (!scene.project(cam, w[k * 3], w[k * 3 + 1], w[k * 3 + 2], q)) { m.visible = false; this.behind++; return false; }
      const x = mirror ? W - q.x : q.x;
      P[k * 2] = x; P[k * 2 + 1] = q.y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    }
    if (x1 < 0 || x0 > W || y1 < 0 || y0 > H) { m.visible = false; return false; }
    this.geom.getBuffer("aVertexPosition").update(P);
    // the feather: per edge, min(F, its distance in from its own screen edge) (0 when the card fills the screen)
    const col = (i) => { let s = 0; for (let j = 0; j <= GY; j++) s += P[(j * (GX + 1) + i) * 2]; return s / (GY + 1); };
    const row = (j) => { let s = 0; for (let i = 0; i <= GX; i++) s += P[(j * (GX + 1) + i) * 2 + 1]; return s / (GX + 1); };
    const xL = col(0), xR = col(GX), yT = row(0), yB = row(GY), F = FEATHER * W, cw = Math.max(1, Math.abs(xR - xL)), ch = Math.max(1, Math.abs(yB - yT));
    const lo = (x) => (this.matte ? 0 : Math.min(F, Math.max(0, x)));   // a cut-out card has no edge to feather
    const u = this.mat.uniforms.uFeather;
    u[0] = lo(mirror ? W - xL : xL) / cw; u[1] = lo(mirror ? xR : W - xR) / cw; u[2] = lo(yT) / ch; u[3] = lo(H - yB) / ch;
    m.visible = true; this.shown++;
    return true;
  }
  destroy() { try { this.mesh.parent?.removeChild(this.mesh); this.mesh.destroy(); } catch { /* gone */ } try { this.geom.destroy(); } catch { /* gone */ } }
}

/**
 * (WP6) A throwaway card in its own container, for compiling the card program ahead (its first draw at 4.49 was a
 * ~10 ms compile in the dash's first frame). -> { stage, destroy() }.
 */
export function cardWarmStage() {
  const stage = new PIXI.Container(), k = new Card(stage, "warm");
  k.setTexture(PIXI.Texture.WHITE);
  k.pos.set([0, 0, 4, 0], 0); k.pos[2 * (GX + 1)] = 0; k.pos[2 * (GX + 1) + 1] = 4;
  k.geom.getBuffer("aVertexPosition").update(k.pos);
  k.mesh.visible = true;
  return { stage, destroy: () => { k.destroy(); try { stage.destroy(); } catch { /* gone */ } } };
}

/* ── the host ───────────────────────────────────────────────────────────── */

export class OathDash {
  /** rig: a stepped clock (both roles on the main thread, synchronously). back / front: the layer containers. */
  constructor({ rig = false, back, front }) {
    this.id = `oathdash${++_uid}`;
    this.rig = !!rig; this.lBack = back; this.lFront = front;
    this.started = false; this.configured = false; this.dropped = false;
    this.dashT = null; this.backOn = false; this.live = 0; this.frames = 0; this.stale = 0; this.staleAfter = 3.4;
    this.cost = { sim: [], draw: [], wall: [], lag: [] }; this.gen = 0; this.errors = 0;
    this.spare = { snap: null, back: null, front: null, light: null };
    this.hits = [];
  }

  #sprites(W, H) {
    if (this.sp) return;
    const BW = (this.BW = Math.ceil(W / DASH_PX)), BH = (this.BH = Math.ceil(H / DASH_PX));
    this.W = W; this.H = H;
    const mk = (parent, add) => { const s = bufferSprite(BW, BH); s.sp.eventMode = "none"; s.sp.visible = false; if (add) s.sp.blendMode = PIXI.BLEND_MODES.ADD; parent.addChild(s.sp); return s; };
    this.sp = { back: mk(this.lBack, false) };
    this.cards = { dragon: new Card(this.lBack, "dragon"), party: new Card(this.lBack, "party") };
    this.sp.front = mk(this.lFront, false); this.sp.light = mk(this.lFront, true);
  }
  #place(mirror, sx = 0, sy = 0) {
    const k = this.H / this.BH, x0 = (this.W - this.BW * k) / 2;
    for (const key of ["back", "front", "light"]) {
      const s = this.sp[key].sp, o = key === "back" ? 0 : 1;   // the front and light ride the roar shake (3.0-3.8)
      s.scale.set(mirror ? -k : k, k);
      s.position.set((mirror ? this.W - x0 : x0) + sx * o, sy * o);
    }
  }

  /** Real clock: the two lanes, their painters warmed on a stand-in geo (the real one comes at 3.0). */
  start(geo) {
    if (this.started || this.dropped) return;
    this.started = true; this.t0Start = performance.now(); this.standIn = plainGeo(geo);
    this.#sprites(geo.W, geo.H);
    if (this.rig) return;
    const n = laneCount();
    this.lanes = n >= 3 ? { sim: 1, draw: 2 } : { sim: 0, draw: 1 };
    this.holds = [...new Set([this.lanes.sim, this.lanes.draw])].filter((l) => l > 0).map((l) => holdLane(l));
    this.role = {};
    for (const r of ["sim", "draw"]) {
      const ch = channel(this.lanes[r]);
      this.role[r] = { name: r, ch, id: `${this.id}:${r}`, ready: false, busy: false, seq: 0, gen: 0, askedAt: 0, warmMs: null, readyMs: null };
      this.#init(this.role[r], geo, true);
    }
  }
  #init(R, geo, warm) {
    R.ready = false; R.busy = false;
    R.ch.init(R.id, { W: this.BW, H: this.BH }, undefined, (m) => this.#onMessage(R, m),
      { painter: "orbdash", orbDash: { role: R.name, geo: plainGeo(geo), seed: DASH_SEED, warm } });
  }

  /** The real fit (fragments at 3.0, the predicted party shot): the main thread's scene (cards, maps) and every role. */
  configure(geo) {
    if (this.dropped || this.configured) return;
    if (!this.started) this.start(geo);
    this.configured = true;
    this.geo = plainGeo(geo);
    this.fit = fitDash(this.geo);
    this.scene = createScene({ ...this.fit.sceneOpts, seed: DASH_SEED, particles: false });
    this.cam = {};
    this.cards.dragon.setWorld(this.fit); this.cards.party.setWorld(this.fit);
    this.gen++;
    if (this.rig) {
      this.local = { sim: makeOathDashRole({ role: "sim", geo: this.geo, exact: true }), draw: makeOathDashRole({ role: "draw", W: this.BW, H: this.BH, geo: this.geo, exact: true }) };
    } else {
      for (const R of Object.values(this.role)) R.geoPending = true;
      this.simAsked = -Infinity; this.snap = null;
    }
    this.configuredAt = performance.now();
  }

  /** Every show step. ctx: { shake: { sx, sy } (the roar's, screen px), rt(kind) -> the card's snapshot texture, wantDragon(): void }. */
  frame(D, ctx = {}) {
    if (this.dropped || !this.configured) return;
    this.D = D;
    if (D >= DASH_SHOW.end || (this.dashT != null && this.dashT > DASH_SHOW.absorbed && this.live === 0 && this.frames > 0)) { this.drop(D >= DASH_SHOW.end ? "black" : "died out"); return; }
    if (this.rig) this.#frameRig(D); else this.#pump();
    if (this.dashT == null) return;
    if (!this.rig && D >= this.staleAfter) { const lag = D - this.dashT; push(this.cost.lag, lag * 1000); if (lag > 1.5 * FDT) this.stale++; }
    // the dragon card: snapshotted the frame the back turns on (a late joiner after it gets the field only)
    if (this.backOn && !this.dragonAsked) { this.dragonAsked = true; if (this.dashT < DASH_SHOW.backOn + 0.08) ctx.wantDragon?.(); }
    const sh = ctx.shake ?? { sx: 0, sy: 0 }, roar = D < 3.8;
    this.#place(this.fit.mirror, roar ? -sh.sx : 0, roar ? -sh.sy : 0);
    for (const k of ["front", "light"]) this.sp[k].sp.visible = true;
    this.sp.back.sp.visible = this.backOn;
    const cam = this.camAt(this.dashT);
    this.cards.dragon.setTexture(ctx.rt?.("dragon")); this.cards.party.setTexture(ctx.rt?.("party")); this.cards.party.setMatte(ctx.rt?.("partyMatte"), ctx.matteRef ?? 1);
    this.cardOn = { dragon: this.cards.dragon.update(this.scene, cam, this.W, this.H, this.fit.mirror, this.backOn && !this.debug?.forceLive),
      party: this.cards.party.update(this.scene, cam, this.W, this.H, this.fit.mirror, this.backOn && !this.debug?.forceLive) };
    if (this.debug?.forceLive) this.sp.back.sp.visible = false;
    if (this.debug?.hideFront) for (const k of ["front", "light"]) this.sp[k].sp.visible = false;
  }

  #frameRig(D) {
    const T = D - SHOW_T0, L = this.local;
    if (T < this.scene.t0 - 1e-9) return;
    const a = performance.now();
    const so = L.sim.draw({ t: T, snap: this.spare.snap });
    const b = performance.now();
    const out = L.draw.draw({ t: T, src: so.layers.snap, back: this.spare.back, front: this.spare.front, light: this.spare.light });
    push(this.cost.sim, b - a); push(this.cost.draw, performance.now() - b);
    this.#take(out, so.msBy.n);
  }

  /** A drawn frame in: the three buffers uploaded (dirty boxes), the clock moved to its time. */
  #take(out, n) {
    const L = out.layers, r = out.rects ?? {};
    // (oath-hit-backdrop) the back turns off (7.31, the camera at rest): its last frame is kept as a still FIELD the show
    // lays under the live heroes until the lids shut (takeField); copied before this frame's upload clears it
    if (this.backOn && !r.back && !this.field) {
      try {
        const res = new PIXI.BufferResource(new Uint8Array(this.sp.back.u8), { width: this.BW, height: this.BH });
        const tex = new PIXI.Texture(new PIXI.BaseTexture(res, { scaleMode: PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.PMA }));
        this.field = { tex, BW: this.BW, BH: this.BH, W: this.W, H: this.H, mirror: !!this.fit?.mirror, dashT: this.dashT, taken: false };
      } catch (e) { warn("oath-dash: the field could not be kept", e); this.field = { tex: null, failed: true }; }
    }
    try {
      takeFrame(this.sp.back, L.back, incl(r.back), this.BW);
      takeFrame(this.sp.front, L.front, incl(r.front), this.BW);
      takeFrame(this.sp.light, L.light, incl(r.light), this.BW);
    } catch (e) { warn("oath-dash: upload failed", e); }
    this.spare.back = L.back; this.spare.front = L.front; this.spare.light = L.light; this.spare.snap = L.src ?? this.spare.snap;
    this.backOn = !!r.back;
    this.dashT = out.msBy.t + SHOW_T0;
    this.live = n ?? this.live;
    this.frames++;
    if (!this.firstAt) this.firstAt = { D: this.D, dashT: this.dashT };
    this.lastMsBy = out.msBy;
  }

  /* ── real clock: the two lanes ── */

  #onMessage(R, m) {
    if (this.dropped) return;
    if (m.type === "ready") {
      R.ready = true; R.warmMs = m.warmMs ?? null; R.readyMs = +(performance.now() - this.t0Start).toFixed(1);
      if (this.role.sim.ready && this.role.draw.ready && this.readyMs == null) this.readyMs = Math.max(this.role.sim.readyMs, this.role.draw.readyMs);
      this.#pump(); return;
    }
    if (m.type === "restart") { R.geoPending = false; this.#init(R, this.geo ?? this.standIn, false); R.gen = -1; return; }
    if (m.type === "error") { R.busy = false; this.errors++; this.lastError = String(m.message ?? "").slice(0, 300); return; }
    if (m.type !== "frame" || m.seq !== R.seq) return;
    R.busy = false;
    const wall = performance.now() - R.askedAt;
    if (R.gen !== this.gen) { this.#keepSpares(R, m.layers); this.#pump(); return; }   // from before the real fit
    if (R.name === "sim") {
      push(this.cost.sim, m.ms ?? 0);
      if (this.snap) this.spare.snap = this.snap.buf;   // an undrawn older one: its buffer goes back to the sim
      this.snap = { t: m.msBy.t, buf: m.layers.snap, n: m.msBy.n };
      this.simN = m.msBy.n;
      this.simLag = { jumps: m.msBy.jumps | 0, catchUpSteps: m.msBy.catchUpSteps | 0 };
      const L = (globalThis.__oathLag ??= { jumps: 0, catchUpSteps: 0, rebakes: 0 });   // (oath-lag-fix) read by the Staging run
      L.jumps = Math.max(L.jumps, this.simLag.jumps); L.catchUpSteps = Math.max(L.catchUpSteps, this.simLag.catchUpSteps);
    } else {
      push(this.cost.draw, m.ms ?? 0); push(this.cost.wall, wall);
      this.#take(m, m.msBy.n);
    }
    this.#pump();
  }
  #keepSpares(R, layers) {
    if (!layers) return;
    if (R.name === "sim") this.spare.snap = layers.snap ?? this.spare.snap;
    else { this.spare.back = layers.back; this.spare.front = layers.front; this.spare.light = layers.light; this.spare.snap = layers.src ?? this.spare.snap; }
  }
  #pump() {
    if (this.rig || this.dropped || !this.configured || this.D == null) return;
    const S = this.role.sim, Dr = this.role.draw, t0 = this.scene.t0, T = this.D - SHOW_T0;
    if (S.ready && !S.busy) {
      const want = t0 + Math.round((T + 2 * FDT - t0) / FDT) * FDT;
      if (want > this.simAsked + 1e-6 && want >= t0 - 1e-9) {
        this.simAsked = want;
        this.#send(S, want, { snap: this.spare.snap });
        this.spare.snap = null;
      }
    }
    if (Dr.ready && !Dr.busy && this.snap) {
      const s = this.snap; this.snap = null;
      this.#send(Dr, s.t, { src: s.buf, back: this.spare.back, front: this.spare.front, light: this.spare.light });
      this.spare.back = this.spare.front = this.spare.light = null;
    }
  }
  #send(R, t, layers) {
    R.busy = true; R.askedAt = performance.now(); R.gen = this.gen;
    const st = R.geoPending ? { T: t, geo: this.geo } : { T: t };
    R.geoPending = false;
    const lay = {};
    for (const [k, v] of Object.entries(layers)) if (v instanceof ArrayBuffer && v.byteLength) lay[k] = v;
    R.ch.draw(R.id, ++R.seq, t, st, null, null, lay);
  }

  /* ── what the show reads ── */

  /**
   * (oath-hit-backdrop) The back's last frame (the still dash field), once, after the back turned off: { tex, BW, BH, W, H,
   * mirror } (the texture is the caller's from here on), or null.
   */
  takeField() {
    const f = this.field;
    if (!f?.tex || f.taken) return null;
    f.taken = true;
    return f;
  }

  /** The dash camera at show time t, at screen size (shake on). */
  camAt(t) { return this.scene.camAt(t - SHOW_T0, this.W, this.H, this.cam); }
  /** The time the cards and hits use now: the frame on screen (rig: the show clock). */
  get t() { return this.dashT; }
  /** True while the party card stands in for the live view (back on: before 7.31). */
  get mapping() { return !!this.configured && !this.dropped && this.backOn; }
  /** A real party-shot point -> where it shows now through the party card (screen px), or null. */
  cardMap(x, y) {
    if (!this.mapping) return null;
    const q = this.fit.cardMap(this.camAt(this.dashT), "party", x, y, {});
    return q ? { x: q.x, y: q.y, s: q.s } : null;
  }
  cardRect(r) {
    if (!r || !this.mapping) return r;
    const P = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([x, y]) => this.cardMap(x, y));
    if (P.some((p) => !p)) return r;
    const xs = P.map((p) => p.x), ys = P.map((p) => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys);
    return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  }
  /**
   * The dash camera's shake at show time t as the show's VIEW shake (screen px, added to the 2D view like the show's own
   * sx / sy): the scene's shake is a camera turn (yaw += sx / f720 moves the world left on screen, pitch += sy / f720 moves
   * it DOWN), mirrored with the dash. (The scene's px are 720-high.)
   */
  shakePx(t) {
    if (!this.scene || t == null) return [0, 0];
    const [sx, sy] = this.scene.shakePx(t - SHOW_T0), k = this.H / 720;
    return [(this.fit.mirror ? -sx : sx) * k, -sy * k];
  }
  /** Orb i's head on screen at show time t (real side), or null. */
  headAt(i, t) {
    if (!this.scene) return null;
    const o = this.scene.orbAt(i, t - SHOW_T0, {}), q = {};
    if (!this.scene.project(this.camAt(t), o.x, o.y, o.z, q)) return null;
    return { x: this.fit.mirror ? this.W - q.x : q.x, y: q.y };
  }
  /** #hits tells us where a hit frame's burst was put (the rig's 3 px assert). */
  noteHit(i, burst) {
    if (this.hits.some((h) => h.i === i) || this.dashT == null) return;
    const head = this.headAt(i, this.dashT);
    this.hits.push({ i, dashT: +this.dashT.toFixed(4), burst: { x: +burst.x.toFixed(1), y: +burst.y.toFixed(1) }, head: head && { x: +head.x.toFixed(1), y: +head.y.toFixed(1) },
      d: head ? +Math.hypot(head.x - burst.x, head.y - burst.y).toFixed(2) : null, mapped: this.mapping });
  }

  status() {
    const R = this.role;
    return { id: this.id, mode: this.rig ? "rig" : "worker", configured: this.configured, dropped: this.dropped, dropWhy: this.dropWhy ?? null, dropAt: this.dropAt ?? null, liveAtDrop: this.liveAtDrop ?? null,
      dashT: this.dashT == null ? null : +this.dashT.toFixed(4), backOn: this.backOn, live: this.live, frames: this.frames, firstAt: this.firstAt ?? null,
      cards: this.cards ? { on: this.cardOn ?? null, behind: { dragon: this.cards.dragon.behind, party: this.cards.party.behind }, hasTex: { dragon: !!this.cards.dragon.tex, party: !!this.cards.party.tex } } : null,
      mirror: this.fit?.mirror ?? null, buffer: this.BW ? [this.BW, this.BH] : null,
      lanes: this.lanes ? { ...this.lanes, mode: { sim: channelMode(this.lanes.sim), draw: channelMode(this.lanes.draw) } } : null,
      ready: R ? { sim: R.sim.readyMs, draw: R.draw.readyMs, warmMs: { sim: R.sim.warmMs, draw: R.draw.warmMs }, both: this.readyMs ?? null } : null,
      cost: { sim: stats(this.cost.sim), draw: stats(this.cost.draw), wall: stats(this.cost.wall), lagMs: stats(this.cost.lag) }, stale: this.stale, errors: this.errors, lastError: this.lastError ?? null,
      lastMsBy: this.lastMsBy ?? null, simLag: this.simLag ?? null, hits: this.hits, field: this.field ? { dashT: this.field.dashT ?? null, taken: !!this.field.taken, failed: !!this.field.failed } : null,
      matte: !!this.cards?.party?.matte, fit: this.fit ? { missing: this.fit.info.missing, planeYawDeg: +this.fit.info.planeYawDeg.toFixed(2), sizeArrive: this.fit.info.sizeArrive.map((x) => +x.toFixed(3)) } : null };
  }

  drop(why = "drop") {
    if (this.dropped) return;
    this.dropped = true; this.dropWhy = why; this.dropAt = this.D ?? null; this.liveAtDrop = this.live;
    if (this.role) for (const R of Object.values(this.role)) { try { R.ch.drop(R.id); } catch { /* gone */ } }
    for (const h of this.holds ?? []) { try { h(); } catch { /* gone */ } }
    this.holds = [];
    for (const s of Object.values(this.sp ?? {})) { try { s.sp.parent?.removeChild(s.sp); s.sp.destroy({ texture: true, baseTexture: true }); } catch { /* gone */ } }
    for (const c of Object.values(this.cards ?? {})) c.destroy();
    if (this.field?.tex && !this.field.taken) { try { this.field.tex.destroy(true); } catch { /* gone */ } this.field.tex = null; }
    try { this.local?.sim.dispose(); this.local?.draw.dispose(); } catch { /* gone */ }
    this.local = null; this.snap = null; this.spare = {};
  }
}

/** The geo the fit needs, as plain data (no textures, tokens or transforms: it crosses to the Workers). */
export function plainGeo(g) {
  if (!g) return null;
  const R = (r) => (r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null);
  return { W: g.W, H: g.H, dir: g.dir, dragon: R(g.dragon),
    heroes: (g.heroes ?? []).map((h) => (h?.rect ? { rect: R(h.rect), chest: h.chest ? { x: h.chest.x, y: h.chest.y } : undefined } : null)),
    frags: (g.frags ?? []).map((f) => (f?.rect ? { rect: R(f.rect), real: !!f.real } : null)) };
}
