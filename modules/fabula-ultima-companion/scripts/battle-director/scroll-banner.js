// Round-banner scroll: the in-game renderer (gate 3 of the approved "soul-dyed vellum scroll"; the look and the beats are
// gate 2's, tools/handoffs/ascension-banner-gate2 — ported, not redesigned). Reads ONE config (round-banner-presets.js).
//
// Cost model (60 fps beside Foundry): nothing heavy runs per frame.
//   - flame + ash: baked ONCE per flameBakeKey in flame-bake-worker.js (kind "scroll-flame", 30 Hz RLE slots, light at
//     half res); playback = unpack + one texture upload per slot change (30 Hz).
//   - sheet (vellum, rolls, wax seal, burn keys): built once per config in the same Worker (kind "scroll-sheet"); the title
//     needs Cinzel, so its masks + its two glow layers are drawn here on a 2D canvas.
//   - the burn (reveal glow, exit charge, seam bands): ONE PIXI filter on the sheet container, keyed by a 16-bit burn-key
//     texture. Smoke = 26 sprites, edge flares = 2 sprites, shadow = 1 sprite.
// Layer: screen space over the canvas (as ZeroTickShow), authored on a 1920x1080 stage scaled to the window (round-plate).
import { warn, log } from "./logger.js";
import { playSfx, playBed, preloadSfx } from "./director-sfx.js";
import { shouldRender } from "./presentation-clock.js";
import { registerAnimation } from "./director-surfaces.js";
import { REGION, FLAME_FRAME, KEY_RANGE, flameBakeKey, sheetState, rollBurn, burstK, smooth, hash2 } from "./scroll-banner-bake.js";
import { SOUND_ROOT, bannerSfxUrls } from "./round-banner-presets.js";

const { x0: RX0, y0: RY0, w: RW, h: RH } = REGION;
const _flames = new Map(), _sheets = new Map();   // flameBakeKey -> entry; sheet key -> entry ({ p, data })
/** Seams for the Node tests (and rigs): everything that touches the browser, the canvas or audio. */
export const __scrollBannerDeps = {
  playSfx, playBed, preloadSfx, shouldRender, registerAnimation, textLayers,
  now: () => performance.now(),
  makeWorker: () => new Worker(new URL("../shared/particle-flame/flame-bake-worker.js", import.meta.url), { type: "module" }),
  ticker: () => canvas.app.ticker,
  renderer: () => canvas.app.renderer,
  parent: () => (canvas.app.stage !== canvas.stage ? canvas.app.stage : canvas.stage),
};
const D = __scrollBannerDeps;

/* ── the Worker: on demand, terminated when nothing is pending ── */
let _w = null, _seq = 0;
const _pending = new Map();
function ask(msg, transfer = []) {
  return new Promise((res, rej) => {
    if (!_w) {
      _w = D.makeWorker();
      _w.onmessage = ({ data }) => {
        const p = _pending.get(data?.id); if (!p) return;
        _pending.delete(data.id); data.error ? p.rej(new Error(data.error)) : p.res(data);
        if (!_pending.size) { try { _w.terminate(); } catch { /* gone */ } _w = null; }
      };
      _w.onerror = (e) => { for (const p of _pending.values()) p.rej(e?.error ?? new Error(String(e?.message ?? e))); _pending.clear(); try { _w.terminate(); } catch { /* gone */ } _w = null; };
    }
    const id = ++_seq; _pending.set(id, { res, rej }); _w.postMessage({ ...msg, id }, transfer);
  });
}
const plain = (cfg) => JSON.parse(JSON.stringify(cfg));
const sheetKey = (cfg) => JSON.stringify([cfg.title, cfg.subtitle, cfg.numeral, cfg.colors, cfg.flame?.heat]);

/** The title masks (for the vellum + the seal) and the two title glow layers (cool / hot), on REGION-size canvases. */
async function textLayers(cfg) {
  try { await document.fonts?.load?.("900 50px Cinzel"); } catch { /* the fallback serif */ }
  const mk = () => { const c = document.createElement("canvas"); c.width = RW; c.height = RH; const g = c.getContext("2d", { willReadFrequently: true }); g.translate(-RX0, -RY0); return [c, g]; };
  const [, meas] = mk(), title = cfg.title, ty = cfg.subtitle ? 346 : 356;
  const rowW = (f) => { meas.font = `900 ${f}px Cinzel`; meas.letterSpacing = `${(0.06 * f).toFixed(1)}px`; return meas.measureText(title).width + 2 * (64 + 22); };
  let fs = 50; while (rowW(fs) > 840 && fs > 30) fs--;
  const draw = (g, color) => {
    g.font = `900 ${fs}px Cinzel`; g.letterSpacing = `${(0.06 * fs).toFixed(1)}px`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = color; g.fillText(title, 960 + 0.03 * fs, ty);
    const tw = rowW(fs) - 2 * (64 + 22);
    for (const s of [-1, 1]) {
      const x0 = 960 + s * (tw / 2 + 22), x1 = x0 + s * 64;
      g.fillRect(Math.min(x0, x1 - s * 7), ty - 2, 57, 2);
      g.save(); g.translate(x1 - s * 4, ty - 1); g.rotate(Math.PI / 4); g.fillRect(-4, -4, 8, 8); g.restore();
    }
    if (cfg.subtitle) { g.font = "700 20px Cinzel"; g.letterSpacing = "3px"; g.fillText(cfg.subtitle, 960, 394); }
  };
  const alpha = (c) => { const d = c.getContext("2d").getImageData(0, 0, RW, RH).data, a = new Uint8Array(RW * RH); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return a; };
  const [tc, tg] = mk(); draw(tg, "#000");
  let numeral = null;
  if (cfg.numeral) {
    const [nc, ng] = mk(), n = String(cfg.numeral);
    ng.font = `900 ${n.length > 2 ? 44 : 52}px Cinzel`; ng.letterSpacing = "3px"; ng.textAlign = "center"; ng.textBaseline = "middle"; ng.fillStyle = "#000"; ng.fillText(n, 960, 494);
    numeral = alpha(nc);
  }
  const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), ink = hx(cfg.colors.ink);
  const glow = (heat) => {
    const [c, g] = mk(); g.lineWidth = 3; g.strokeStyle = "rgba(3,20,9,.85)";
    g.font = `900 ${fs}px Cinzel`; g.letterSpacing = `${(0.06 * fs).toFixed(1)}px`; g.textAlign = "center"; g.textBaseline = "middle";
    g.strokeText(title, 960 + 0.03 * fs, ty);
    const col = `rgb(${ink.map((v) => Math.round(v + (255 - v) * heat * 0.5)).join(",")})`;
    for (const [sc, b] of [["rgba(43,217,107,.55)", 28 + 14 * heat], ["#2bd96b", 12], [cfg.colors.inkGlow, 3]]) { g.shadowColor = sc; g.shadowBlur = b; draw(g, col); }
    return c;
  };
  const hot0 = cfg.flame.heat > 1 ? 0.4 : 0;
  return { masks: { title: alpha(tc), numeral }, cool: glow(hot0), hot: glow(1), hot0, fs };
}

function entries(cfg) {
  const fk = flameBakeKey(cfg), sk = sheetKey(cfg);
  let fl = _flames.get(fk);
  if (!fl) {
    const a = D.now();
    fl = { data: null }; _flames.set(fk, fl);
    fl.p = ask({ kind: "scroll-flame", cfg: plain(cfg) }).then((d) => { fl.data = d; log(`scroll-banner: flame ${cfg.id} baked (${d.N} slots, ${(d.stats.bytes / 1e6).toFixed(1)} MB, worker ${d.stats.ms} ms, ready after ${Math.round(D.now() - a)} ms)`); return d; },
      (e) => { if (_flames.get(fk) === fl) _flames.delete(fk); warn(`scroll-banner: flame bake for ${cfg.id} failed (the banner plays without flame)`, e); return null; });
  }
  let sh = _sheets.get(sk);
  if (!sh) {
    sh = { data: null }; _sheets.set(sk, sh);
    sh.p = (async () => {
      const tl = await D.textLayers(cfg), m = tl.masks;
      const d = await ask({ kind: "scroll-sheet", cfg: plain(cfg), masks: m }, [m.title.buffer, ...(m.numeral ? [m.numeral.buffer] : [])]);
      sh.data = { ...d, text: tl }; return sh.data;
    })().catch((e) => { if (_sheets.get(sk) === sh) _sheets.delete(sk); warn(`scroll-banner: sheet build for ${cfg.id} failed`, e); return null; });
  }
  return { fl, sh };
}
/** Warm a config ahead of time (battle preload): its flame bake, its sheet, its SFX. Idempotent; never rejects. */
export function prepareScrollBanner(cfg) {
  if (!cfg) return Promise.resolve(null);
  try { D.preloadSfx(bannerSfxUrls(cfg)); } catch (e) { warn("scroll-banner: sfx preload threw", e); }
  const { fl, sh } = entries(cfg);
  return Promise.all([sh.p, fl.p]).then(([sheet, flame]) => ({ sheet, flame }));
}
/** Forget every bake (battle end). Shows in flight keep what they hold. */
export function releaseScrollBanners() { _flames.clear(); _sheets.clear(); }

/* ── the burn filter (motion.html renderFrame's per-pixel pass, on the GPU) ── */
const BURN_FRAG = `precision highp float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler; uniform sampler2D uKey;
uniform highp vec4 inputSize; uniform highp vec4 outputFrame;
uniform vec3 uStage; uniform float uR, uF, uCharge, uFresh, uFr;
const vec3 DEEP = vec3(.169,.851,.420), WHITE = vec3(1.), MINT = vec3(.863,1.,.824), HOT = vec3(.365,1.,.431), BODY = vec3(.235,.839,.424), SOUL = vec3(.651,1.,.612), CHAR = vec3(.016,.024,.016);
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec4 src = texture2D(uSampler, vTextureCoord);
  if (src.a <= 0.0) { gl_FragColor = vec4(0.); return; }
  vec2 S = (outputFrame.xy + vTextureCoord * inputSize.xy - uStage.xy) / uStage.z;
  vec2 E = floor((S - vec2(960., 422.)) * .5);
  vec4 kt = texture2D(uKey, (E + vec2(${(OXK())}) + .5) / vec2(${RW / 2}., ${RH / 2}.));
  float k = (kt.r * 65280. + kt.g * 255.) / 65535. * ${KEY_RANGE.span.toFixed(3)} + ${KEY_RANGE.min.toFixed(3)};
  vec3 c = src.rgb / src.a;
  float dr = uR - abs(S.x - 960.);
  if (uFresh > 0. && dr > 0. && dr < 120.) c += DEEP * .32 * uFresh * exp(-dr / 34.);
  if (uCharge > 0. && k < .2) c += DEEP * uCharge * .9 * (1. - k / .2) * (.7 + .3 * h3(vec3(E, uFr)));
  if (uF > -1.) {
    float d = k - uF, fl = h3(vec3(E, uFr));
    if (d < 0.) { gl_FragColor = vec4(0.); return; }
    if (d < .03) c = fl > .4 ? WHITE : MINT;
    else if (d < .06) c = fl > .5 ? HOT : BODY;
    else if (d < .12) c = h3(vec3(E, 77.)) > .94 ? SOUL : CHAR;
    else if (d < .18) c = mix(c, CHAR, .65);
    else if (d < .3) c = mix(c, DEEP, .18) + DEEP * .12;
  }
  gl_FragColor = vec4(min(c, 1.) * src.a, src.a);
}`;
function OXK() { return `${(960 - RX0) / 2}., ${(422 - RY0) / 2}.`; }

/* ── play ── */
const fromRGBA = (bytes, w, h, linear = false) => PIXI.Texture.fromBuffer(new Uint8Array(bytes.buffer, bytes.byteOffset, w * h * 4), w, h,
  { scaleMode: linear ? PIXI.SCALE_MODES.LINEAR : PIXI.SCALE_MODES.NEAREST, alphaMode: PIXI.ALPHA_MODES.UNPACK });
const unpack = (rle, dst) => { dst.fill(0); let o = 0, i = 0; const n = rle.length; while (o < n) { i += rle[o++]; const l = rle[o++], e = o + l; while (o < e) dst[i++] = rle[o++]; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Play one banner on THIS client. opts: { clock (() => ms; default performance.now), startAt (s into the banner),
 * onDock (called once at timings.dockAt: the wiring docks the round bar with cfg.dockedLabel), waitMs (how long to wait
 * for an unfinished flame bake before playing without flame; default 2500) }. Resolves when everything is torn down.
 */
export async function playScrollBanner(cfg, opts = {}) {
  let docked = false;
  const dock = () => { if (opts.onDock && !docked) { docked = true; try { opts.onDock(); } catch (e) { warn("scroll-banner: onDock threw", e); } } };
  try {
    if (!cfg || !D.shouldRender()) { dock(); return; }
    try { D.preloadSfx(bannerSfxUrls(cfg)); } catch { /* logged inside */ }
    const { fl, sh } = entries(cfg);
    const sheet = await sh.p;
    if (!sheet) { dock(); return; }
    const flame = fl.data ?? (await Promise.race([fl.p, wait(opts.waitMs ?? 2500).then(() => null)]));
    if (!flame) warn(`scroll-banner: ${cfg.id} plays without its flame (bake not ready)`);
    await runShow(cfg, sheet, flame, opts, dock);
  } catch (e) { warn("scroll-banner: play threw", e); dock(); }
}

function runShow(cfg, sheet, flame, opts, dock) {
  const B = cfg.timings, clock = opts.clock ?? D.now, t0 = clock() - Math.max(0, Number(opts.startAt) || 0) * 1000;
  const own = [];                                          // every texture this show made (destroyed at the end)
  const T = (tex) => { own.push(tex); return tex; };
  const sp = (tex, parent, blend) => { const s = new PIXI.Sprite(tex); if (blend) s.blendMode = blend; parent.addChild(s); return s; };
  const root = new PIXI.Container(); root.name = "fud-scroll-banner"; root.eventMode = "none";
  const stage = new PIXI.Container(); root.addChild(stage);
  D.parent().addChild(root);
  // the soft drop shadow + green glow under the sheet (motion.html #cv drop-shadows), one blurred sprite
  const shC = document.createElement("canvas"); shC.width = 1100; shC.height = 220; {
    const g = shC.getContext("2d"); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 16; g.shadowOffsetY = 10; g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(60, 44, 980, 136);
    g.shadowColor = "rgba(43,217,107,.28)"; g.shadowBlur = 18; g.shadowOffsetY = 0; g.fillRect(60, 44, 980, 136);
  }
  const shadow = sp(T(PIXI.Texture.from(shC)), stage);
  const smokeTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); g.fillStyle = "rgba(255,255,255,.16)"; g.beginPath(); g.arc(32, 32, 32, 0, 7); g.fill(); g.fillStyle = "rgba(255,255,255,.14)"; g.beginPath(); g.arc(32, 32, 20, 0, 7); g.fill(); return T(PIXI.Texture.from(c)); })();
  const smoke = Array.from({ length: 26 }, () => { const s = sp(smokeTex, stage); s.anchor.set(0.5); s.tint = 0x4e5658; s.visible = false; return s; });
  const sheetC = new PIXI.Container(); stage.addChild(sheetC);
  const parchBT = T(fromRGBA(sheet.parch, RW, RH)).baseTexture, parchTex = T(new PIXI.Texture(parchBT, new PIXI.Rectangle(0, 0, RW, RH)));
  const parch = sp(parchTex, sheetC); parch.y = RY0;
  const cutTex = (c) => { const bt = T(PIXI.Texture.from(c)).baseTexture; return T(new PIXI.Texture(bt, new PIXI.Rectangle(0, 50, RW, 150))); };
  const titleCool = sp(cutTex(sheet.text.cool), sheetC), titleHot = sp(cutTex(sheet.text.hot), sheetC);
  const rollTex = T(fromRGBA(sheet.roll, 32, 190)), rolls = [sp(rollTex, sheetC), sp(rollTex, sheetC)];
  const seal = sheet.seal ? sp(T(fromRGBA(sheet.seal, 140, 136)), sheetC) : null;
  if (seal) { seal.x = 890; seal.visible = false; }
  const keyTex = T(fromRGBA(sheet.key, sheet.keyW, sheet.keyH));
  const burn = new PIXI.Filter(undefined, BURN_FRAG, { uKey: keyTex, uStage: new Float32Array(3), uR: 0, uF: -9, uCharge: 0, uFresh: 0, uFr: 0 });
  try { burn.resolution = D.renderer().resolution || 1; } catch { /* default */ }
  sheetC.filters = [burn];
  // the flame (+ ash) and its light, replayed from the bake
  let fc = null, flb = null, fcS = null, flS = null, slot = -1;
  if (flame) {
    const F = FLAME_FRAME, lw = F.w / flame.lightScale, lh = F.h / flame.lightScale;
    fc = new Uint32Array(F.w * F.h); flb = new Uint32Array(lw * lh);
    fcS = sp(T(fromRGBA(fc, F.w, F.h)), stage); flS = sp(T(fromRGBA(flb, lw, lh, true)), stage, PIXI.BLEND_MODES.SCREEN);
    for (const [s, k] of [[fcS, 2], [flS, 2 * flame.lightScale]]) { s.position.set(960 + 2 * F.ox, 422 + 2 * F.oy); s.scale.set(k); }
  }
  const flareTex = (() => { const c = document.createElement("canvas"); c.width = 256; c.height = 1; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, "rgba(43,217,107,1)"); gr.addColorStop(0.38, "rgba(43,217,107,.35)"); gr.addColorStop(1, "rgba(43,217,107,0)"); g.fillStyle = gr; g.fillRect(0, 0, 256, 1); return T(PIXI.Texture.from(c)); })();
  const flares = cfg.colors.edgeGlow > 0 ? [sp(flareTex, root, PIXI.BLEND_MODES.SCREEN), sp(flareTex, root, PIXI.BLEND_MODES.SCREEN)] : [];
  try { D.registerAnimation({ kind: "scroll-banner", durationMs: B.end * 1000 }); } catch { /* registry optional */ }

  const url = (f) => SOUND_ROOT + f, cues = (cfg.sfx?.consume ?? []).map((c) => ({ ...c, done: false }));
  let bed = null, bedDone = !cfg.sfx?.burn, finished = false, timer = null, resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  const ticker = D.ticker();
  const finish = () => {
    if (finished) return; finished = true;
    try { ticker.remove(step); } catch { /* gone */ }
    clearTimeout(timer); try { bed?.stop(); } catch { /* gone */ }
    dock();
    try { sheetC.filters = null; burn.destroy?.(); } catch { /* gone */ }
    try { root.parent?.removeChild(root); root.destroy({ children: true }); } catch (e) { warn("scroll-banner: teardown threw", e); }
    for (const t of own) { try { t.destroy(true); } catch { /* gone */ } }
    own.length = 0; resolveDone();
  };
  function step() {
    if (finished) return;
    const t = (clock() - t0) / 1000;
    if (t >= B.end) { finish(); return; }
    try { draw(t); } catch (e) { warn("scroll-banner: frame threw", e); finish(); }
  }
  function draw(t) {
    // sound
    if (!bedDone && t >= B.burstEnd - 0.05) {
      if (!bed) bed = D.playBed(url(cfg.sfx.burn.file), { vol: 0, offset: t - (B.burstEnd - 0.05), loop: true });
      bed.setVolume(cfg.sfx.burn.vol * Math.min(1.5, rollBurn(t, B) + 0.35 * burstK(t, B)));
      if (t > B.exitStart + 0.5) { bed.stop(); bedDone = true; }
    }
    for (const c of cues) if (!c.done && t >= B.exitStart + c.at) { c.done = true; D.playSfx(url(c.file), c.vol); }
    if (t >= B.dockAt) dock();
    // where the stage is: screen space over the panned canvas, 1920x1080 scaled to fit
    const par = root.parent;
    if (par && typeof canvas !== "undefined" && par === canvas.stage) {
      try { root.transform.setFromMatrix(canvas.stage.worldTransform.clone().invert()); } catch { /* next frame */ }
      if (par.children[par.children.length - 1] !== root) par.addChild(root);
    }
    const scr = D.renderer().screen, k = Math.min(scr.width / 1920, scr.height / 1080), ox = (scr.width - 1920 * k) / 2, oy = (scr.height - 1080 * k) / 2;
    stage.position.set(ox, oy); stage.scale.set(k);
    // the sheet
    const st = sheetState(t, B), R = st.R, arrive = smooth(0, 0.08, t);
    sheetC.alpha = arrive; sheetC.y = Math.round(-10 * (1 - arrive));
    const pf = parchTex.frame; pf.x = Math.max(0, 960 - R - RX0); pf.width = Math.min(RW - pf.x, 2 * R); parchTex.updateUvs(); parch.x = RX0 + pf.x;
    const cx0 = Math.max(0, 960 - R + 10 - RX0), cx1 = Math.min(RW, 960 + R - 10 - RX0), heat = Math.min(1, 1 - smooth(B.burstEnd, B.openFast + 0.6, t) + sheet.text.hot0);
    for (const s of [titleCool, titleHot]) {
      s.visible = cx1 - cx0 >= 1;
      if (s.visible) { const f = s.texture.frame; f.x = cx0; f.width = cx1 - cx0; s.texture.updateUvs(); s.position.set(RX0 + cx0, 280); }
    }
    titleHot.alpha = sheet.text.hot0 < 1 ? (heat - sheet.text.hot0) / (1 - sheet.text.hot0) : 1;
    rolls[0].position.set(Math.round(960 - R - 15), 262); rolls[1].position.set(Math.round(960 + R - 15), 262);
    if (seal) { seal.visible = t >= B.sealIn[0]; seal.y = 418 + Math.round(-24 * (1 - smooth(B.sealIn[0], B.sealIn[1], t))); }
    const u = burn.uniforms; u.uStage[0] = ox; u.uStage[1] = oy; u.uStage[2] = k; u.uR = R; u.uF = st.f; u.uCharge = st.charge; u.uFresh = st.fresh; u.uFr = st.fr;
    const gone = 1 - smooth(B.exitStart, B.exitEnd, t);
    shadow.visible = gone > 0; shadow.alpha = arrive * gone; shadow.scale.set((2 * R + 20) / 980, 1); shadow.position.set(960 - (2 * R + 20) / 2 - 60 * shadow.scale.x, 286 - 44 + sheetC.y);
    // smoke (motion.html smoke())
    const sk = smooth(B.exitStart, B.exitStart + 0.25, t) * (1 - smooth(B.end - 0.3, B.end, t));
    smoke.forEach((s, i) => {
      const h = (n) => hash2(i, n, 90), age = t - B.exitStart - h(2) * 0.4;
      s.visible = sk > 0 && age >= 0 && age < 1.2;
      if (!s.visible) return;
      s.position.set(520 + h(1) * 880, 400 - age * (90 + 60 * h(3)) - 20 * h(4)); s.scale.set((18 + age * 46) / 32); s.alpha = sk * (1 - age / 1.2);
    });
    // the flame slot
    if (flame) {
      const n = Math.min(flame.N - 1, Math.max(0, Math.floor(t * flame.hz)));
      if (n !== slot) { slot = n; unpack(flame.slots[n].color, fc); unpack(flame.slots[n].light, flb); fcS.texture.baseTexture.resource.update(); flS.texture.baseTexture.resource.update(); }
    }
    // edge flares (II / I)
    const ef = cfg.colors.edgeGlow * smooth(0.4, 0.7, t) * (1 - smooth(B.exitStart, B.exitEnd, t));
    flares.forEach((s, i) => { s.visible = ef > 0; s.alpha = ef; s.scale.set((i ? -760 : 760) * k / 256, scr.height); s.position.set(i ? scr.width : 0, 0); });
  }
  ticker.add(step);
  timer = setTimeout(finish, (B.end + 2) * 1000);           // a stalled ticker (hidden window) never strands it
  log(`scroll-banner: ${cfg.id} begins${flame ? "" : " (no flame)"}`);
  step();
  return done;
}
