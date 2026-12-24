// ============================================================================
// Screen storm: the CS001 opening mockup's night storm on a walk map, from the
// scene flag flags.fabula-ultima-companion.ambience.screenStorm (Oni 2026-12-24:
// "stick to the mockup exactly"). Ported as is from opening.js (r17 approved):
//
//   - a navy veil over the whole view      rgba(8,14,34,.38)
//   - drifting mist: three sheets of the mockup's 256 px fbm noise (colour
//     168,182,204), [scale, dx px/s, dy px/s, alpha]: [4.2, 22, -3, .34],
//     [2.6, 36, 2, .26], [6.5, 12, -1, .22]
//   - lightning every 6-12 s: a cold flash rgba(220,230,255,.42 x b), b the
//     mockup's pattern (1 / .25 / .85, then fading out by 700 ms), thunder
//     (Thunder1/3/6, volume .32) 0.4-1.1 s later on the Ambient channel
//   - rain: 420 thin drops (1.4 px, #cfe0ff, alpha .15-.42, 18-42 px long,
//     1700-2400 px/s, leaning 0.18 left)
//
// All of it in SCREEN space, over the map and its tokens, under every event and
// UI layer (a canvas right after #board). Sizes are the mockup's 1920 x 1080
// stage, scaled to the window. Each client draws its own; nothing is synced.
// A hidden tab draws nothing. Reduced-motion players get no flash.
//
//   screenStorm: true                       the mockup's storm as is
//   screenStorm: { veil, mist, rain, bolts } false turns that part off
// ============================================================================

const MODULE_ID = "fabula-ultima-companion";
const TAG = "[ONI][ScreenStorm]";
const CANVAS_ID = "oni-screen-storm";
const STAGE = { w: 1920, h: 1080 };
const MIST = [[4.2, 22, -3, 0.34], [2.6, 36, 2, 0.26], [6.5, 12, -1, 0.22]];
const THUNDER = ["Thunder1", "Thunder3", "Thunder6"].map((n) => `https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/${n}.ogg`);

const rnd = (a, b) => a + Math.random() * (b - a);
const reduceMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** The parts to draw, from the scene flag; null when the scene has none. Plain, for tests. */
export function readScreenStorm(raw) {
  if (!raw) return null;
  const o = raw === true ? {} : (typeof raw === "object" ? raw : null);
  if (!o) return null;
  return { veil: o.veil !== false, mist: o.mist !== false, rain: o.rain !== false, bolts: o.bolts !== false };
}

/** The mockup's flash level b at d ms into a strike (0 after 700 ms). Plain, for tests. */
export function boltLevel(d) {
  if (d < 0 || d > 700) return 0;
  return d < 90 ? 1 : d < 160 ? 0.25 : d < 230 ? 0.85 : Math.max(0, 1 - (d - 230) / 470);
}

// the mockup's mist sheet: 256 px fbm noise, four octaves, smoothstepped into alpha
function makeNoise() {
  const N = 256, c = document.createElement("canvas"); c.width = c.height = N;
  const x = c.getContext("2d"), img = x.createImageData(N, N);
  const lat = (p) => { const L = []; for (let i = 0; i < p * p; i++) L.push(Math.random()); return L; };
  const octs = [4, 8, 16, 32].map((p) => ({ p, L: lat(p) }));
  const sm = (t) => t * t * (3 - 2 * t), lerp = (a, b, t) => a + (b - a) * t;
  const val = (o, xx, yy) => {
    const f = o.p / N, gx = xx * f, gy = yy * f, x0 = Math.floor(gx), y0 = Math.floor(gy), tx = sm(gx - x0), ty = sm(gy - y0), P = o.p;
    const at = (i, j) => o.L[((j % P + P) % P) * P + ((i % P + P) % P)];
    return lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty);
  };
  for (let yy = 0; yy < N; yy++) for (let xx = 0; xx < N; xx++) {
    let v = 0, a = 0.5, tot = 0;
    for (const o of octs) { v += val(o, xx, yy) * a; tot += a; a *= 0.5; }
    v /= tot;
    const k = Math.min(1, Math.max(0, (v - 0.36) / 0.44)), al = k * k * (3 - 2 * k), i = (yy * N + xx) * 4;
    img.data[i] = 168; img.data[i + 1] = 182; img.data[i + 2] = 204; img.data[i + 3] = 255 * al;
  }
  x.putImageData(img, 0, 0);
  return c;
}

const state = { cfg: null, el: null, ctx: null, raf: 0, last: 0, rain: null, noise: null, pat: null, bolt: 0, boltT0: 0, boltNext: 0 };

function thunder() {
  const src = THUNDER[Math.floor(Math.random() * THUNDER.length)];
  setTimeout(() => {
    try { foundry.audio.AudioHelper.play({ src, volume: 0.32, autoplay: true, loop: false, channel: "environment" }, false); } catch (_) {}
  }, rnd(400, 1100));
}

function frame(t) {
  state.raf = requestAnimationFrame(frame);
  const { el, ctx, cfg } = state;
  if (!el || !cfg) return;
  const dt = Math.min(0.05, Math.max(0, (t - (state.last || t)) / 1000)); state.last = t;
  if (document.visibilityState === "hidden") return;
  const W = window.innerWidth, H = window.innerHeight;
  if (el.width !== W || el.height !== H) { el.width = W; el.height = H; }
  // the mockup's 1920 x 1080 stage, covering the window
  const k = Math.max(W / STAGE.w, H / STAGE.h), sw = W / k, sh = H / k;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
  ctx.setTransform(k, 0, 0, k, 0, 0);
  if (cfg.veil) { ctx.fillStyle = "rgba(8,14,34,.38)"; ctx.fillRect(0, 0, sw, sh); }
  if (cfg.mist) {
    if (!state.noise) state.noise = makeNoise();
    if (!state.pat) state.pat = ctx.createPattern(state.noise, "repeat");
    const sec = t / 1000;
    for (const [sc, dx, dy, al] of MIST) {
      state.pat.setTransform(new DOMMatrix().translate(sec * dx, sec * dy).scale(sc));
      ctx.globalAlpha = al; ctx.fillStyle = state.pat; ctx.fillRect(0, 0, sw, sh);
    }
    ctx.globalAlpha = 1;
  }
  if (cfg.bolts) {
    if (t > state.boltNext) { state.boltNext = t + rnd(6000, 12000); state.bolt = 0.75; state.boltT0 = t; thunder(); }
    const b = state.bolt ? boltLevel(t - state.boltT0) * state.bolt : 0;
    if (b > 0 && !reduceMotion()) { ctx.fillStyle = `rgba(220,230,255,${0.42 * b})`; ctx.fillRect(0, 0, sw, sh); }
  }
  if (cfg.rain) {
    if (!state.rain) state.rain = Array.from({ length: 420 }, () => ({ x: rnd(0, STAGE.w), y: rnd(0, STAGE.h), v: rnd(1700, 2400), l: rnd(18, 42), a: rnd(0.15, 0.42) }));
    ctx.lineCap = "round"; ctx.strokeStyle = "#cfe0ff"; ctx.lineWidth = 1.4;
    for (const d of state.rain) {
      d.y += d.v * dt; d.x -= d.v * dt * 0.18;
      if (d.y > sh + 40) { d.y = rnd(-80, -10); d.x = rnd(0, sw + 200); }
      ctx.globalAlpha = d.a; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * 0.18, d.y - d.l); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function teardown() {
  if (state.raf) cancelAnimationFrame(state.raf);
  state.el?.remove();
  Object.assign(state, { cfg: null, el: null, ctx: null, raf: 0, last: 0, rain: null, pat: null, bolt: 0 });
}

function build() {
  teardown();
  const fu = canvas?.scene?.flags?.[MODULE_ID];
  if (fu?.oniFabula?.general?.surfaceFxEnabled === false) return;
  const cfg = readScreenStorm(fu?.ambience?.screenStorm);
  if (!cfg) return;
  const board = document.getElementById("board");
  const el = document.createElement("canvas");
  el.id = CANVAS_ID;
  Object.assign(el.style, { position: "fixed", left: "0", top: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "0" });
  if (board?.parentNode) board.insertAdjacentElement("afterend", el); else document.body.prepend(el);
  state.cfg = cfg; state.el = el; state.ctx = el.getContext("2d");
  state.boltNext = performance.now() + rnd(6000, 12000);
  state.raf = requestAnimationFrame(frame);
}

Hooks.on("canvasReady", () => { try { build(); } catch (e) { console.warn(TAG, "build failed", e); } });
Hooks.on("canvasTearDown", () => teardown());
Hooks.on("updateScene", (scene, change) => {
  if (scene?.id !== canvas?.scene?.id) return;
  if (foundry.utils.hasProperty(change, `flags.${MODULE_ID}.ambience`) || foundry.utils.hasProperty(change, `flags.${MODULE_ID}.oniFabula`)) build();
});
