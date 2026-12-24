/**
 * Fabula Ultima Companion - Map ambience (wisps, motes, sparks, crystal glows)
 * Foundry VTT v12
 *
 * File:
 * scripts/map-system/map-ambience.js
 *
 * What this does:
 * - Draws a walk map's living details exactly as the approved Maelstrom
 *   Confluence mockup drew them, from one scene flag:
 *     flags.fabula-ultima-companion.ambience = {
 *       wisps:  { alpha: 0.2 }                       near mist drifting over everything
 *       motes:  { count: 70 }                        specks rising and twinkling round the view
 *       sparks: [{ x, y, rx, ry }]                   some motes rise from these (the living sigils)
 *       glows:  [[x, y, r]]                          soft pulsing glows on painted crystals
 *               or { x, y, r, color: 0xffb46e, flicker: true, alpha: 0.45 }
 *                                                    a coloured glow; flicker = a candle's
 *                                                    fast uneven flicker instead of the pulse
 *                                                    (Fafnir Castle - Entrance)
 *       shafts: { items: [[x, w, phase]], length: 820, lean: -150, alpha: 0.1, color: 0xdccdff }
 *                                                    light shafts falling from the map's top
 *                                                    edge at x (w wide there, 2.4 w at the
 *                                                    foot), shimmering and swaying slowly
 *       clouds: { layers: [{ s, spin, dx, dy, a }], pivot: [x, y], density: 1, flash: 0.7 }
 *                                                    the Sacrificial Altar mockup's cloud sea,
 *                                                    ported as is: soft fbm noise sheets (made
 *                                                    here, 256 px, the mockup's colours) that
 *                                                    turn round pivot (map px) at spin rad/s and
 *                                                    drift dx, dy px/s, s = map px per noise px,
 *                                                    a = alpha; drawn only where the walk-depth
 *                                                    weight map's green says mist; a lightning
 *                                                    strike (map-storm.js) lifts them additively
 *       glows:  { …, wave: [w, phase, min, power] }   a timed pulse instead: alpha = peak x
 *                                                    (min + (1 - min) x (0.5 + 0.5 sin(w t - phase))^power)
 *                                                    (Sealed Cavern Camp: seal stars in turn, ward runes)
 *       motes:  { count: 60, fromMist: true, ember: 0.2 }
 *                                                    fromMist: the specks rise out of the
 *                                                    walk-parallax mist (the weight map's
 *                                                    green), a share of them warm embers
 *       motes:  { …, fromMist: true, color, color2, share2, rise: [min, max], life: [min, max],
 *                 size: [min, max], alpha }          mist motes in other colours / pace (px, s)
 *       held:   { edge: [[x, y]…], dir: [dx, dy], count: 26, color: 0x5fcf7a, alpha: 0.2,
 *                 shimmer: { color: 0xd8ffd6, alpha: 0.05, width: 7 } }
 *                                                    gas held at a ward line (Sealed Cavern Camp
 *                                                    mockup): puffs drift from the dir side up to
 *                                                    the edge polyline and thin out there, behind
 *                                                    tokens; a faint pale line breathes on the edge
 *       spores: { preset: "gas" | "crystal" | "ember" | "dust", points: [[x, y]] }
 *                                                    rising specks (Underground Decor mockup):
 *                                                    "gas" rise out of the surface mask,
 *                                                    "crystal" mostly from the points,
 *                                                    "dust" pale specks hanging anywhere in view
 *                                                    (a list of these runs several presets at once)
 *       puffs:  true                                 gas belches rising from the mask (behind tokens)
 *       drips:  true                                 drops falling onto the mask, rings spreading
 *       drips:  { points: [[x, y]], fall: [min, max], land: "dust" | "rings" }
 *                                                    drops falling from these ceiling points,
 *                                                    landing min..max px lower in a dust puff
 *                                                    (Cave Dwelling) or rings
 *       steam:  [[x, y]]                             soft steam puffs rising from cups, kettles, pots
 *                                                    (Sleeping Sheep Inn mockup r2), over the tokens
 *       clips:  [{ base, x, y, w, alpha }]           looping pixelfx decor clips (fireflies…):
 *                                                    <base>_back.webm behind tokens,
 *                                                    <base>_front.webm over them,
 *                                                    <base>_light.webm over them, blend ADD.
 *                                                    x, y = the clip's bottom-centre on the map,
 *                                                    w = width in map px. A single file instead:
 *                                                    { src, x, y, w, alpha, blend: "add", front }
 *     }
 *
 *   Fafnir Encounter (Treasure Hoard mockup r9), all in PAINTING px (from the map
 *   image's top-left; the scene's padding is added here):
 *       candles: { items: [[x, y, r, "c" | "f" | "w"]], level: 1, violet: 0 }
 *               …, front: true, fireScale: 1.1, interior: true
 *                                                    interiors page: glows drawn over the tokens, fire
 *                                                    glows 1.1x (default behind, 1.15x); interior = the
 *                                                    level comes from the interior look (below)
 *       embers: [[x, y]]                             interiors page: sparks rising from ovens and forges
 *                                                    (5 a second, at most 12, 0.9-1.8 s, orange glow)
 *       rose:   [x, y, r]                            interiors page: the church rose window's light on
 *                                                    the floor (warm + faint blue), off at night
 *       motes:  { box, …, glow: true }               box motes drawn as the interiors page's soft glows
 *                                                    (r x 2.2) instead of dots
 *   The interior look (painted-look.js) sets per time of day: candle level and radius, mote alpha, rose
 *   on/off (api setInteriorLook). It survives a rebuild.
 *                                                    candle glows (c), a fire bowl (f, 15% wider),
 *                                                    wall sconces (w, 60% as bright); each
 *                                                    flickers on its own. level dims or lifts them
 *                                                    all, violet (0..1) turns them violet with a
 *                                                    pale flame. MapAmbience.setCandles() changes
 *                                                    both live (the Set Ambience event row); the
 *                                                    scene flag ambienceState.candles keeps the
 *                                                    result. A candle on a bobbing tile rides it;
 *                                                    the rest slide with the walk parallax.
 *       clouds: { sheets: [{ poly: [[x, y]…], pivot: [x, y], layers: [{ s, spin, dx, dy, a }] }],
 *                 blur: 24, density: 1.2, flash: 1.1, under: true }
 *                                                    the cloud sea per hole: each sheet turns
 *                                                    round its own pivot, masked by its polygon
 *                                                    softened by blur px instead of the weight
 *                                                    map's green; under: below the map's tiles
 *                                                    (floating debris passes over it)
 *       mist:   { polys: [[[x, y]…]], spawn: [[x0, x1, y0, y1]], every: [ms, ms], cap: 40,
 *                 density: 1.2 }                     soft puffs welling up out of the holes,
 *                                                    clipped to them, under the tiles, brighter
 *                                                    in a lightning strike
 *       glints: { poly: [[x, y]…], max: 9, chance: 0.08 }
 *                                                    gold glints: a four-point twinkle with a
 *                                                    warm glow, chance per 60 fps frame
 *       motes:  { box: [x0, y0, x1, y1], respawn: [y0, y1], count: 64, rise: [5, 13],
 *                 size: [0.8, 2], color: 0xffe2a0 }  warm dust rising in a box, twinkling, over
 *                                                    the tokens; back to the respawn band at y0 + 30
 *       shafts: { items: [[x, w, lean, phase]], linear: true, alpha: 0.085, color: 0xe2d6ff,
 *                 pulse: [1.9, 0.75, 0.25], sway: [4.3, 14] }
 *                                                    four-number items lean on their own; pulse =
 *                                                    [period s, base, swing], sway = [period s, px];
 *                                                    linear: the mockup's straight fade
 *   spores/puffs/drips spawn from the surface FX mask
 *   (assets/surface-fx/<background>.webp, see map-surface-fx.js).
 *   Scene Config "Ambient FX" set to OFF (surfaceFxEnabled false) stops all of it.
 * - Layers: glows sit among the tokens' layer but behind them (over the island
 *   and stone tiles); motes and sparks in front of the tokens; wisps over all.
 * - A glow inside a bobbing tile (tile-bob.js) rides that tile.
 *
 * Client-only, writes nothing. Reduced-motion players get the glows, still,
 * and no wisps or motes. A hidden tab skips the work.
 */

(() => {
  const TAG = "[ONI][MapAmbience]";
  const MODULE_ID = "fabula-ultima-companion";
  const FLAG = "ambience";

  window.oni = window.oni || {};
  if (window.oni.MapAmbience?.installed) return;

  // Numbers from the mockup (scratchpad maelstrom.src.html: WISP_FRAG, drawMotes, drawCrystals).
  const MOTE = { sigilShare: 0.3, color: 0xd6aaff, alpha: 0.5, sigilColor: 0xffd6ff, sigilAlpha: 0.75, sway: 6, spreadX: 1.1 };
  const SORT_BEHIND = -100000;   // event-worldFx.js SORT.BEHIND_TOKENS
  const SORT_FRONT = 1000000;    // SORT.OVER_TOKENS

  const reduceMotion = () => matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;

  const WISP_VERT = `
attribute vec2 aVertexPosition;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
varying vec2 vWorld;
void main() {
  vWorld = aVertexPosition;
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
}`;
  const WISP_FRAG = `
precision highp float;
varying vec2 vWorld;
uniform vec2 uCam;
uniform vec2 uMap;
uniform float uTime;
uniform float uAlpha;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }
void main() {
  vec2 q = vWorld + (uCam - uMap * 0.5) * 0.35;   // a near layer: drifts faster than the camera
  float n = fbm(q * 0.0038 + vec2(uTime * 0.03, uTime * 0.008));
  float n2 = fbm(q * 0.0085 - vec2(uTime * 0.018, -uTime * 0.006));
  float a = smoothstep(0.56, 0.9, n * 0.72 + n2 * 0.44) * uAlpha;
  gl_FragColor = vec4(vec3(0.8, 0.62, 0.96) * a, a);
}`;

  const state = { cfg: null, root: null, glowLayer: null, frontLayer: null, wisp: null, glows: [], motes: [], tick: null, t0: performance.now(), last: performance.now(),
    cand: null, spores: [], puffs: [], drips: [], dripGfx: null, puffT: 0, dripT: 0, buildId: 0,
    clipVideos: [], clipTextures: [], shafts: [], mistCand: null, clouds: null, flash: 0,
    candles: [], candleNow: { level: 1, violet: 0 }, candleTween: null, under: [], mist: null, glints: null, boxMotes: null, steam: null };
  let dotTex = null, glowTex = null, sporeTex = null, puffTex = null, whiteGlowTex = null, shaftTex = null, linShaftTex = null, candleTex = null, softTex = null;
  let cloudCanvas = null;   // the noise the cloud sheets tile; the mist puffs are cut from it
  const SORT_UNDER_TILES = -1e9;   // map-storm.js UNDER_TILES: clouds here, mist puffs +1, the abyss storm +2
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  // Painting px -> canvas px (the scene's padding).
  const ilook = { candleRadius: 1, moteAlpha: 1, rose: true, level: null };
  const P = (x, y) => { const d = canvas.dimensions; return [d.sceneX + +x, d.sceneY + +y]; };
  const inPoly = (px, py, poly) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) ins = !ins; } return ins; };
  const polyOk = (p) => Array.isArray(p) && p.length >= 3 && p.every((q) => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1]));
  // The hoard mockup's candle flicker (fafnir.js flick(), t in ms).
  const candleFlick = (ms, i) => 0.72 + 0.16 * Math.sin(ms / 97 + i * 1.7) + 0.12 * Math.sin(ms / 43 + i * 4.1) * Math.sin(ms / 311 + i);
  const WEIGHT_DIR = "modules/fabula-ultima-companion/assets/walk-depth";
  const EMBER = 0xffaa64;
  // A candle's flicker: three uneven sines (Sacrificial Altar mockup, flick()).
  const flick = (t, ph) => 0.78 + 0.12 * Math.sin(t * 10.3 + ph * 3) + 0.08 * Math.sin(t * 24.4 + ph * 7) + 0.06 * Math.sin(t * 4.3 + ph);
  // A glow entry, array or object, as one shape.
  function glowEntry(e) {
    if (Array.isArray(e)) return { x: +e[0], y: +e[1], r: +e[2] };
    if (e && typeof e === "object") return { x: +e.x, y: +e.y, r: +e.r, color: Number.isFinite(+e.color) ? +e.color : null, flicker: e.flicker === true, alpha: Number.isFinite(+e.alpha) ? +e.alpha : null,
      wave: Array.isArray(e.wave) && e.wave.length >= 1 && e.wave.every((v) => Number.isFinite(+v)) ? e.wave.map(Number) : null };
    return null;
  }

  // Numbers from the Underground Decor mockup (stepParticles / drawFx).
  const SPORE = {
    gas: { cap: 90, rate: 40, vy: [22, 55], color: 0xc8ff82, fromPoints: 0 },
    crystal: { cap: 46, rate: 14, vy: [10, 26], color: 0xd7afff, fromPoints: 0.7 },
    // Valley camp mockup (2026-11-06): sparks off a campfire, bright at birth, fading out.
    ember: { cap: 10, rate: 5, vy: [22, 42], color: 0xffa64d, fromPoints: 1, jitter: [12, 5], life: [1.4, 2.8], size: [8, 14], fadeOut: true },
    // Cave Dwelling mockup (2026-11-07): slow pale dust hanging in the room light.
    dust: { cap: 40, rate: 9, vy: [-3, 4], color: 0xd2c8be, anywhere: true, life: [5, 9], size: [5, 10], alpha: 0.35, sway: 4 },
  };
  const sporeList = (cfg) => (Array.isArray(cfg?.spores) ? cfg.spores : cfg?.spores ? [cfg.spores] : [])
    .filter((s) => s && SPORE[s.preset]);
  const pointDrips = (cfg) => (cfg?.drips && typeof cfg.drips === "object" && Array.isArray(cfg.drips.points) && cfg.drips.points.length ? cfg.drips : null);
  const MASK_DIR = "modules/fabula-ultima-companion/assets/surface-fx";
  const rnd = (a, b) => a + Math.random() * (b - a);

  function makeParticleTextures() {
    if (!sporeTex) {   // the mock's spore gradient: a, a*.35 at 35%, 0 at the edge
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      sporeTex = PIXI.Texture.from(c);
    }
    if (!puffTex) {    // the mock's belch gradient at full strength; sprite alpha carries the mock's a
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(150,235,95,1)"); gr.addColorStop(0.55, "rgba(95,190,60,0.5)"); gr.addColorStop(1, "rgba(60,140,40,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      puffTex = PIXI.Texture.from(c);
    }
  }

  function backdropKey(src) {
    if (typeof src !== "string" || !src) return null;
    let s = src.split(/[?#]/)[0];
    s = s.slice(s.lastIndexOf("/") + 1);
    try { s = decodeURIComponent(s); } catch (_) { /* keep raw */ }
    const dot = s.lastIndexOf(".");
    return (dot > 0 ? s.slice(0, dot) : s) || null;
  }

  // Spawn points where the surface mask is solid (the mock's candidate rule).
  function loadCandidates(scene, id) {
    const key = backdropKey(scene?.background?.src);
    if (!key) return;
    const img = new Image();
    img.onload = () => {
      if (id !== state.buildId) return;
      try {
        const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas"); c.width = w; c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, w, h).data, d = canvas.dimensions;
        const kx = d.sceneWidth / w, ky = d.sceneHeight / h, out = [];
        for (let i = 0; i < w * h; i++) {
          if (px[i * 4] > 0.85 * 255 && i % 3 === 0) out.push([d.sceneX + ((i % w) + Math.random()) * kx, d.sceneY + (Math.floor(i / w) + Math.random()) * ky]);
        }
        state.cand = out;
      } catch (e) { console.warn(TAG, "mask read failed; no gas/drip spawns", e); }
    };
    img.onerror = () => { if (id === state.buildId) console.warn(TAG, `no surface mask for ${key}; puffs/drips/gas spores off`); };
    img.src = `${MASK_DIR}/${key}.webp`;
  }

  function inView(v, x, y, pad = 80) { return Math.abs(x - v.x) < v.w / 2 + pad && Math.abs(y - v.y) < v.h / 2 + pad; }
  function pickCand(v) {
    const L = state.cand; if (!L || !L.length) return null;
    for (let i = 0; i < 12; i++) { const p = L[(Math.random() * L.length) | 0]; if (inView(v, p[0], p[1])) return p; }
    return null;
  }

  function makeTextures() {
    if (!dotTex) {
      const c = document.createElement("canvas"); c.width = c.height = 32;
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
      dotTex = PIXI.Texture.from(c);
    }
    if (!glowTex) {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      gr.addColorStop(0, "rgba(226,170,255,1)"); gr.addColorStop(0.45, "rgba(178,108,255,0.5)"); gr.addColorStop(1, "rgba(150,70,240,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      glowTex = PIXI.Texture.from(c);
    }
    if (!whiteGlowTex) {   // for coloured glows: the tint carries the colour
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.38)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      whiteGlowTex = PIXI.Texture.from(c);
    }
    if (!candleTex) {      // the hoard mockup's candle gradient: .55, .22 at 35%, 0 (sprite alpha carries the .55)
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,0.4)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      candleTex = PIXI.Texture.from(c);
    }
    if (!softTex) {        // a plain radial fade, 1 to 0 (a glint's glow)
      const c = document.createElement("canvas"); c.width = c.height = 64;
      const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      softTex = PIXI.Texture.from(c);
    }
    if (!linShaftTex) {    // the hoard mockup's shaft: a straight fade, top to foot
      const c = document.createElement("canvas"); c.width = 8; c.height = 256;
      const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
      linShaftTex = PIXI.Texture.from(c);
    }
    if (!shaftTex) {       // a light shaft: bright at the top, gone at the foot
      const c = document.createElement("canvas"); c.width = 8; c.height = 256;
      const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.6, "rgba(255,255,255,0.62)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 8, 256);
      shaftTex = PIXI.Texture.from(c);
    }
  }

  // The mockup's cloud noise (altar.js NOISE): 256 px tileable fbm, 4 octaves, lavender,
  // alpha from a smoothstep of the noise. Random each load, as in the mockup.
  let cloudTex = null;
  function cloudTexture() {
    if (cloudTex && !cloudTex.baseTexture?.destroyed) return cloudTex;
    const N = 256, c = document.createElement("canvas"); c.width = c.height = N;
    const x = c.getContext("2d"), img = x.createImageData(N, N);
    const lerp = (a, b, t) => a + (b - a) * t, sm = (t) => t * t * (3 - 2 * t);
    const octs = [4, 8, 16, 32].map((p) => ({ p, L: Array.from({ length: p * p }, Math.random) }));
    const val = (o, xx, yy) => {
      const f = o.p / N, gx = xx * f, gy = yy * f, x0 = Math.floor(gx), y0 = Math.floor(gy), tx = sm(gx - x0), ty = sm(gy - y0), P = o.p;
      const at = (i, j) => o.L[((j % P + P) % P) * P + ((i % P + P) % P)];
      return lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty);
    };
    for (let yy = 0; yy < N; yy++) for (let xx = 0; xx < N; xx++) {
      let v = 0, a = 0.5, tot = 0; for (const o of octs) { v += val(o, xx, yy) * a; tot += a; a *= 0.5; } v /= tot;
      const k = Math.max(0, Math.min(1, (v - 0.38) / 0.42)), al = k * k * (3 - 2 * k), i = (yy * N + xx) * 4, lift = 0.75 + 0.45 * v;
      img.data[i] = Math.min(255, 150 * lift); img.data[i + 1] = Math.min(255, 134 * lift); img.data[i + 2] = Math.min(255, 186 * lift); img.data[i + 3] = 255 * al;
    }
    x.putImageData(img, 0, 0);
    cloudCanvas = c;
    cloudTex = PIXI.Texture.from(c);
    cloudTex.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT;
    return cloudTex;
  }

  // The clouds: two stacks of the same sheets (normal, and additive for a strike), each
  // masked by the weight map's mist, between the storm's bolts and the glows.
  function buildClouds(scene, cfg, id) {
    const key = backdropKey(scene?.background?.src);
    if (!key) return;
    const img = new Image();
    img.onload = () => {
      if (id !== state.buildId) return;
      try {
        const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas"); c.width = w; c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, w, h);
        for (let i = 0; i < w * h; i++) { const m = d.data[i * 4 + 1]; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = m; d.data[i * 4 + 3] = 255; }
        g.putImageData(d, 0, 0);
        const maskTex = PIXI.Texture.from(c);
        const dim = canvas.dimensions, tex = cloudTexture();
        const layers = (Array.isArray(cfg.layers) ? cfg.layers : []).map((L) => ({ s: +L.s || 2, spin: +L.spin || 0, dx: +L.dx || 0, dy: +L.dy || 0, a: Number.isFinite(+L.a) ? +L.a : 0.4 }));
        const pivot = Array.isArray(cfg.pivot) ? [+cfg.pivot[0], +cfg.pivot[1]] : [dim.sceneWidth / 2, dim.sceneHeight * 0.9];
        const stack = (add) => {
          const box = new PIXI.Container();
          box.elevation = 0; box.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS; box.sort = SORT_BEHIND - 0.5; box.eventMode = "none";
          box.position.set(dim.sceneX, dim.sceneY);
          const sprites = layers.map((L) => {
            const t = new PIXI.TilingSprite(tex, dim.sceneWidth, dim.sceneHeight);
            t.alpha = L.a * (Number(cfg.density) || 1);
            if (add) t.blendMode = PIXI.BLEND_MODES.ADD;
            box.addChild(t);
            return t;
          });
          const mask = new PIXI.Sprite(maskTex); mask.width = dim.sceneWidth; mask.height = dim.sceneHeight;
          box.addChild(mask); box.mask = mask;
          canvas.primary.addChild(box);
          return { box, sprites };
        };
        state.clouds = { layers, pivot, normal: stack(false), lit: stack(true), flashK: Number.isFinite(+cfg.flash) ? +cfg.flash : 0.7, maskTex };
        state.clouds.lit.box.alpha = 0;
        placeClouds((performance.now() - state.t0) / 1000);
      } catch (e) { console.warn(TAG, "clouds failed", e); }
    };
    img.onerror = () => { if (id === state.buildId) console.warn(TAG, `no weight map for ${key}; no clouds`); };
    img.src = `${WEIGHT_DIR}/${key}.webp`;
  }

  // Cloud sheets (Treasure Hoard): one churn per hole, each masked by its own polygon,
  // blurred (the mockup blurs its half-size mask 12 px = 24 map px). Same two stacks.
  function buildCloudSheets(cfg) {
    const dim = canvas.dimensions, tex = cloudTexture(), blur = Number.isFinite(+cfg.blur) ? +cfg.blur : 24;
    const dens = Number(cfg.density) || 1, under = cfg.under === true;
    const sheets = [];
    for (const sh of cfg.sheets) {
      if (!polyOk(sh?.poly) || !Array.isArray(sh.layers) || !sh.layers.length) continue;
      // the mask at half size, as the mockup's
      const k = 0.5, c = document.createElement("canvas"); c.width = Math.ceil(dim.sceneWidth * k); c.height = Math.ceil(dim.sceneHeight * k);
      const raw = document.createElement("canvas"); raw.width = c.width; raw.height = c.height;
      const r = raw.getContext("2d"); r.fillStyle = "#fff"; r.beginPath();
      sh.poly.forEach(([x, y], i) => (i ? r.lineTo(x * k, y * k) : r.moveTo(x * k, y * k))); r.closePath(); r.fill();
      const m = c.getContext("2d"); m.filter = `blur(${blur * k}px)`; m.drawImage(raw, 0, 0); m.filter = "none";
      const maskTex = PIXI.Texture.from(c);
      const layers = sh.layers.map((L) => ({ s: +L.s || 2, spin: +L.spin || 0, dx: +L.dx || 0, dy: +L.dy || 0, a: Number.isFinite(+L.a) ? +L.a : 0.4 }));
      const pivot = Array.isArray(sh.pivot) ? [+sh.pivot[0], +sh.pivot[1]] : [dim.sceneWidth / 2, dim.sceneHeight];
      const stack = (add) => {
        const box = new PIXI.Container();
        box.elevation = 0; box.eventMode = "none";
        if (under) { box.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TILES; box.sort = SORT_UNDER_TILES; }
        else { box.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS; box.sort = SORT_BEHIND - 0.5; }
        box.position.set(dim.sceneX, dim.sceneY);
        const sprites = layers.map((L) => {
          const t = new PIXI.TilingSprite(tex, dim.sceneWidth, dim.sceneHeight);
          t.alpha = clamp(L.a * dens, 0, 1);
          if (add) t.blendMode = PIXI.BLEND_MODES.ADD;
          box.addChild(t);
          return t;
        });
        const mask = new PIXI.Sprite(maskTex); mask.width = dim.sceneWidth; mask.height = dim.sceneHeight;
        box.addChild(mask); box.mask = mask;
        canvas.primary.addChild(box);
        return { box, sprites };
      };
      const one = { layers, pivot, normal: stack(false), lit: stack(true), maskTex };
      one.lit.box.alpha = 0;
      sheets.push(one);
    }
    state.clouds = { sheets, flashK: Number.isFinite(+cfg.flash) ? +cfg.flash : 0.7 };
    placeClouds((performance.now() - state.t0) / 1000);
  }

  // The mockup's pattern transform: translate(P) rotate(spin t) translate(-P + drift t) scale(s).
  function placeClouds(t) {
    const C0 = state.clouds; if (!C0) return;
    if (C0.sheets) { for (const sh of C0.sheets) placeCloudSet({ ...sh, flashK: C0.flashK }, t); return; }
    placeCloudSet(C0, t);
  }
  function placeCloudSet(C, t) {
    const still = reduceMotion(), sec = still ? 0 : t;
    C.layers.forEach((L, i) => {
      const th = sec * L.spin, cs = Math.cos(th), sn = Math.sin(th);
      const ex = sec * L.dx - C.pivot[0], ey = sec * L.dy - C.pivot[1];
      const px = C.pivot[0] + cs * ex - sn * ey, py = C.pivot[1] + sn * ex + cs * ey;
      for (const st of [C.normal, C.lit]) {
        const sp = st.sprites[i]; if (!sp || sp.destroyed) continue;
        sp.tileTransform.position.set(px, py);
        sp.tileTransform.rotation = th;
        sp.tileTransform.scale.set(L.s, L.s);
      }
    });
    C.lit.box.alpha = Math.min(1, state.flash * C.flashK);
  }

  // Where the walk-parallax mist is (the weight map's green), for motes that rise out of it.
  function loadMistCandidates(scene, id) {
    const key = backdropKey(scene?.background?.src);
    if (!key) return;
    const img = new Image();
    img.onload = () => {
      if (id !== state.buildId) return;
      try {
        const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas"); c.width = w; c.height = h;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, w, h).data, d = canvas.dimensions;
        const kx = d.sceneWidth / w, ky = d.sceneHeight / h, out = [];
        for (let i = 0; i < w * h; i += 3) if (px[i * 4 + 1] > 0.55 * 255) out.push([d.sceneX + ((i % w) + Math.random()) * kx, d.sceneY + (Math.floor(i / w) + Math.random()) * ky]);
        state.mistCand = out;
      } catch (e) { console.warn(TAG, "mist read failed; motes rise anywhere", e); }
    };
    img.onerror = () => { if (id === state.buildId) console.warn(TAG, `no weight map for ${key}; motes rise anywhere`); };
    img.src = `${WEIGHT_DIR}/${key}.webp`;
  }

  function readCfg(scene) {
    // Scene Config "Ambient FX" off — only on scenes set up for surface FX: an unticked
    // box saves false on every scene, and Maelstrom's ambience has no such switch.
    const fu = scene?.flags?.[MODULE_ID];
    if (fu?.surfaceFx && fu?.oniFabula?.general?.surfaceFxEnabled !== true) return null;
    const raw = scene?.flags?.[MODULE_ID]?.[FLAG];
    return raw && typeof raw === "object" ? raw : null;
  }

  function layer(sort) {
    const c = new PIXI.Container();
    c.elevation = 0;
    c.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS;
    c.sort = sort;
    c.eventMode = "none";
    canvas.primary.addChild(c);
    return c;
  }

  function teardown() {
    if (state.tick) { try { canvas.app.ticker.remove(state.tick); } catch (_) {} state.tick = null; }
    const sheetBoxes = (state.clouds?.sheets ?? []).flatMap((sh) => [sh.normal?.box, sh.lit?.box]);
    for (const c of [state.glowLayer, state.frontLayer, state.wisp, state.clouds?.normal?.box, state.clouds?.lit?.box, ...sheetBoxes, ...state.under]) { try { c?.parent?.removeChild(c); c?.destroy({ children: true }); } catch (_) {} }
    try { state.clouds?.maskTex?.destroy(true); } catch (_) {}
    for (const sh of state.clouds?.sheets ?? []) { try { sh.maskTex?.destroy(true); } catch (_) {} }
    state.candleTween?.done?.();
    state.under = []; state.candles = []; state.candleTween = null; state.mist = null; state.glints = null; state.boxMotes = null; state.steam = null; state.embers = null; state.rose = null;
    state.clouds = null; state.flash = 0; state.held = null;
    state.glowLayer = state.frontLayer = state.wisp = null;
    for (const v of state.clipVideos) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_) {} }
    for (const t of state.clipTextures) { try { t.destroy(true); } catch (_) {} }
    state.clipVideos = []; state.clipTextures = [];
    state.glows = []; state.motes = []; state.cfg = null; state.shafts = []; state.mistCand = null;
    state.spores = []; state.puffs = []; state.drips = []; state.dripGfx = null; state.cand = null; state.buildId++;
  }

  // The view the camera shows, in map px.
  function view() {
    const s = canvas.stage.scale.x || 1;
    const scr = canvas.screenDimensions ?? [window.innerWidth, window.innerHeight];
    return { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y, w: scr[0] / s, h: scr[1] / s };
  }

  function seedMote(m, anywhere) {
    const v = view(), sparks = state.cfg.sparks ?? [];
    const sig = sparks.length && Math.random() < MOTE.sigilShare ? sparks[Math.floor(Math.random() * sparks.length)] : null;
    const mc = state.cfg.motes?.fromMist ? state.mistCand : null;
    let mp = null;
    if (mc?.length) for (let i = 0; i < 12 && !mp; i++) { const p = mc[(Math.random() * mc.length) | 0]; if (inView(v, p[0], p[1], 120)) mp = p; }
    if (mp) {
      // rising out of the cloud: faster, a share of them warm embers (Fafnir Castle - Entrance)
      const mo = state.cfg.motes, rng = (r, a, b) => (Array.isArray(r) && r.length === 2 ? +r[0] + Math.random() * (r[1] - r[0]) : a + Math.random() * (b - a));
      m.x = mp[0]; m.y = mp[1]; m.sig = false; m.vy = rng(mo.rise, 45, 85); m.life = rng(mo.life, 3, 5.5);
      m.max = m.life; m.sz = Array.isArray(mo.size) ? rng(mo.size) / 2 : 0.8 + Math.random() * 1.3;
      m.sw = Array.isArray(mo.size) ? rng(null, 0.6, 1.4) : 1 + Math.random(); m.ph = Math.random() * Math.PI * 2;
      m.ember = Math.random() < (Number(mo.ember) || 0);
      m.alpha = Number.isFinite(+mo.alpha) ? +mo.alpha : null;
      const second = Number.isFinite(+mo.color2) && Math.random() < (Number(mo.share2) || 0);
      m.sprite.tint = m.ember ? EMBER : second ? +mo.color2 : Number.isFinite(+mo.color) ? +mo.color : MOTE.color;
      m.sprite.width = m.sprite.height = 2 * m.sz;
      return;
    }
    m.ember = false; m.alpha = null;
    if (sig) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
      m.x = sig.x + Math.cos(a) * sig.rx * 0.8 * r; m.y = sig.y + Math.sin(a) * sig.ry * 0.8 * r;
      m.sig = true; m.vy = 10 + Math.random() * 12; m.life = 2.2 + Math.random() * 1.6;
    } else {
      m.x = v.x + (Math.random() - 0.5) * v.w * MOTE.spreadX;
      m.y = anywhere ? v.y + (Math.random() - 0.5) * v.h : v.y + v.h * (0.25 + Math.random() * 0.35);
      m.sig = false; m.vy = 6 + Math.random() * 9; m.life = 4 + Math.random() * 6;
    }
    m.max = m.life; m.sz = 0.9 + Math.random() * 1.6; m.sw = 0.6 + Math.random() * 0.8; m.ph = Math.random() * Math.PI * 2;
    m.sprite.tint = m.sig ? MOTE.sigilColor : MOTE.color;
    const d = 2 * m.sz * (m.sig ? 1.2 : 1);
    m.sprite.width = m.sprite.height = d;
  }

  // ── Gas held at a ward line (Sealed Cavern Camp mockup r1, ported line for line) ──
  // Puffs start up to 160 px out along dir from a random point of the edge polyline,
  // drift in at 10-22 px/s, and thin out as they reach it; a soft line breathes on it.
  let heldTex = null;
  function buildHeld(h) {
    if (!heldTex) {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.5, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128); heldTex = PIXI.Texture.from(c);
    }
    const edge = h.edge.map(([x, y]) => [+x, +y]), dir = Array.isArray(h.dir) ? h.dir.map(Number) : [0, -1];
    const color = Number.isFinite(+h.color) ? +h.color : 0x5fcf7a, alpha = Number.isFinite(+h.alpha) ? +h.alpha : 0.2;
    const box = new PIXI.Container(); state.glowLayer.addChild(box);
    const puffs = [];
    for (let i = 0; i < (Number(h.count) || 26); i++) { const s = new PIXI.Sprite(heldTex); s.anchor.set(0.5); s.tint = color; box.addChild(s); const m = { s }; seedHeld(m, edge, true); puffs.push(m); }
    let line = null;
    if (h.shimmer !== false) {
      line = new PIXI.Graphics(); line.blendMode = PIXI.BLEND_MODES.ADD; line.filters = [new PIXI.BlurFilter(6)]; state.glowLayer.addChild(line);
    }
    const sh = h.shimmer && typeof h.shimmer === "object" ? h.shimmer : {};
    state.held = { edge, dir, alpha, puffs, line, shColor: Number.isFinite(+sh.color) ? +sh.color : 0xd8ffd6, shAlpha: Number.isFinite(+sh.alpha) ? +sh.alpha : 0.05, shWidth: Number(sh.width) || 7 };
  }
  function seedHeld(m, E, first) {
    const i = (Math.random() * (E.length - 1)) | 0, u = Math.random();
    m.bx = E[i][0] + (E[i + 1][0] - E[i][0]) * u; m.by = E[i][1] + (E[i + 1][1] - E[i][1]) * u - 6;
    m.d = first ? Math.random() * 160 : 110 + Math.random() * 70; m.v = 10 + Math.random() * 12; m.r = 70 + Math.random() * 70; m.ph = Math.random() * Math.PI * 2; m.life = 0;
  }
  function stepHeld(dt, t) {
    const H = state.held, [fx, fy] = H.dir;
    for (const m of H.puffs) {
      if (m.s.destroyed) continue;
      m.d -= m.v * dt; m.life += dt; if (m.d <= 0) seedHeld(m, H.edge, false);
      const near = Math.max(0, Math.min(1, m.d / 70)), fadeIn = Math.max(0, Math.min(1, m.life / 1.5));
      m.s.position.set(m.bx + fx * m.d + Math.sin(m.life * 0.7 + m.ph) * 10, m.by + fy * m.d);
      m.s.width = m.s.height = m.r * (1.25 - 0.35 * near);
      m.s.alpha = H.alpha * fadeIn * Math.pow(near, 0.6);
    }
    if (H.line && !H.line.destroyed) {
      const g = H.line; g.clear(); g.lineStyle(H.shWidth, H.shColor, H.shAlpha + H.shAlpha * Math.sin(t * 1.7));
      H.edge.forEach(([x, y], i) => (i ? g.lineTo(x, y + 4) : g.moveTo(x, y + 4)));
    }
  }

  // A glow inside a bobbing tile rides it.
  function bobOffset(x, y) {
    for (const tile of canvas.tiles?.placeables ?? []) {
      const d = tile.document;
      if (!d.flags?.[MODULE_ID]?.bob || !tile.mesh) continue;
      if (x >= d.x && x <= d.x + d.width && y >= d.y && y <= d.y + d.height) return tile;
    }
    return null;
  }

  // ── Treasure Hoard (Fafnir Encounter mockup r9) ──

  function candleState(scene) {
    const k = scene?.flags?.[MODULE_ID]?.ambienceState?.candles;
    return k && typeof k === "object" ? k : null;
  }
  function buildCandles(scene, cc) {
    const kept = candleState(scene);
    state.candleNow = { level: cc.interior === true && Number.isFinite(ilook.level) ? ilook.level : Number.isFinite(+kept?.level) ? +kept.level : Number.isFinite(+cc.level) ? +cc.level : 1,
      violet: Number.isFinite(+kept?.violet) ? +kept.violet : Number.isFinite(+cc.violet) ? +cc.violet : 0 };
    cc.items.forEach((it, i) => {
      if (!Array.isArray(it) || !Number.isFinite(+it[0]) || !Number.isFinite(+it[1]) || !(+it[2] > 0)) return;
      const [x, y] = P(it[0], it[1]), kind = String(it[3] || "c");
      const s = new PIXI.Sprite(candleTex); s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD;
      let flame = null;
      if (kind !== "w") { flame = new PIXI.Sprite(dotTex); flame.anchor.set(0.5); flame.blendMode = PIXI.BLEND_MODES.ADD; flame.tint = 0xe6d2ff; flame.width = 4.4 * 16 / 15; flame.height = 9 * 16 / 15; }
      const into = cc.front === true ? state.frontLayer : state.glowLayer;
      into.addChild(s); if (flame) into.addChild(flame);
      state.candles.push({ s, flame, x, y, r: +it[2], kind, i, tile: bobOffset(x, y) });
    });
  }
  // Where a candle is drawn: riding its bobbing tile, else slid with the walk parallax.
  function candleAt(c) {
    const tile = c.tile;
    if (tile?.mesh && !tile.mesh.destroyed) {
      const d = tile.document;
      return [c.x + tile.mesh.x - (d.x + d.width / 2), c.y + tile.mesh.y - (d.y + d.height / 2)];
    }
    const o = globalThis.FUCompanion?.api?.walkParallax?.offsetAt?.(c.x, c.y);
    return o ? [c.x + o.x, c.y + o.y] : [c.x, c.y];
  }
  function stepCandles(ms, still) {
    const tw = state.candleTween;
    if (tw) {
      const u = clamp((performance.now() - tw.t0) / tw.ms, 0, 1), e = u * u * (3 - 2 * u);
      state.candleNow = { level: lerp(tw.from.level, tw.to.level, e), violet: lerp(tw.from.violet, tw.to.violet, e) };
      if (u >= 1) { state.candleTween = null; tw.done?.(); }
    }
    const { level, violet: vio } = state.candleNow;
    const col = (Math.round(lerp(255, 185, vio)) << 16) | (Math.round(lerp(176, 130, vio)) << 8) | Math.round(lerp(104, 255, vio));
    for (const c of state.candles) {
      if (c.s.destroyed) continue;
      const f = (still ? 0.85 : candleFlick(ms, c.i)) * level * (c.kind === "w" ? 0.6 : 1);
      const rr = c.r * (0.75 + 0.35 * level) * (c.kind === "f" ? state.fireScale : 1) * (state.cfg?.candles?.interior ? ilook.candleRadius : 1);
      const [x, y] = candleAt(c);
      c.s.position.set(x, y); c.s.width = c.s.height = rr * 2; c.s.tint = col; c.s.alpha = clamp(0.55 * f, 0, 1);
      if (c.flame) { c.flame.position.set(x, y - 2); c.flame.alpha = vio > 0.05 ? clamp(0.5 * vio * f, 0, 1) : 0; }
    }
  }
  /** Tween the candles to { level, violet } over seconds; resolves when done. */
  function setCandles({ level, violet, seconds } = {}) {
    const from = { ...state.candleNow };
    const to = { level: Number.isFinite(+level) ? +level : from.level, violet: Number.isFinite(+violet) ? clamp(+violet, 0, 1) : from.violet };
    const ms = Math.max(0, (Number(seconds) || 0) * 1000);
    state.candleTween?.done?.();
    if (!ms || !state.candles.length) { state.candleNow = to; state.candleTween = null; return Promise.resolve(); }
    return new Promise((done) => { state.candleTween = { from, to, ms, t0: performance.now(), done }; });
  }

  function underLayer(sort) {
    const c = new PIXI.Container();
    c.elevation = 0; c.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TILES; c.sort = sort; c.eventMode = "none";
    canvas.primary.addChild(c); state.under.push(c);
    return c;
  }
  // The mockup's PUFFS: four 128 px crops of the cloud noise, faded round the edge.
  let mistTexs = null;
  function mistTextures() {
    cloudTexture();
    if (mistTexs && cloudCanvas) return mistTexs;
    mistTexs = [0, 1, 2, 3].map((i) => {
      const N = 128, p = document.createElement("canvas"); p.width = p.height = N;
      const q = p.getContext("2d"); q.drawImage(cloudCanvas, i * 64, (i % 2) * 96, 128, 128, 0, 0, N, N);
      q.globalCompositeOperation = "destination-in";
      const gr = q.createRadialGradient(N / 2, N / 2, 8, N / 2, N / 2, N / 2); gr.addColorStop(0, "#000"); gr.addColorStop(1, "rgba(0,0,0,0)");
      q.fillStyle = gr; q.fillRect(0, 0, N, N);
      return PIXI.Texture.from(p);
    });
    return mistTexs;
  }
  function buildMist(m) {
    const polys = m.polys.filter(polyOk).map((p) => p.map(([x, y]) => [+x, +y]));
    const box = underLayer(SORT_UNDER_TILES + 1);
    const mask = new PIXI.Graphics(); mask.beginFill(0xffffff);
    for (const p of polys) mask.drawPolygon(p.flatMap(([x, y]) => P(x, y)));
    mask.endFill(); box.addChild(mask); box.mask = mask;
    const spawn = (Array.isArray(m.spawn) ? m.spawn : []).filter((b) => Array.isArray(b) && b.length === 4);
    state.mist = { polys, spawn, box, list: [], next: 0, every: Array.isArray(m.every) ? m.every.map(Number) : [140, 280], cap: Number(m.cap) || 40,
      dens: clamp(Number.isFinite(+m.density) ? +m.density : 1, 0, 1.5), texs: mistTextures() };
  }
  function stepMist(ms) {
    const M = state.mist;
    if (ms > M.next && M.list.length < M.cap && M.polys.length) {
      M.next = ms + rnd(M.every[0], M.every[1]);
      const side = Math.random() < 0.5 ? 0 : 1, poly = M.polys[Math.min(side, M.polys.length - 1)], b = M.spawn[side] ?? M.spawn[0];
      if (b) {
        let x, y, n = 0;
        do { x = rnd(b[0], b[1]); y = rnd(b[2], b[3]); n++; } while (!inPoly(x, y, poly) && n < 30);
        if (n < 30) {
          const spr = new PIXI.Sprite(M.texs[Math.floor(rnd(0, 4))]); spr.anchor.set(0.5); M.box.addChild(spr);
          M.list.push({ spr, x, y, vx: (side ? 1 : -1) * rnd(4, 16), vy: -rnd(10, 24), r0: rnd(50, 90), t0: ms, life: rnd(5000, 8000), rot: rnd(0, 6), vr: rnd(-0.12, 0.12) });
        }
      }
    }
    const lift = state.flash;
    M.list = M.list.filter((p) => {
      const u = (ms - p.t0) / p.life;
      if (u >= 1 || p.spr.destroyed) { try { p.spr.destroy(); } catch (_) {} return false; }
      const sec = (ms - p.t0) / 1000, r = p.r0 * (1 + u * 1.8), [x, y] = P(p.x + p.vx * sec, p.y + p.vy * sec);
      p.spr.position.set(x, y); p.spr.rotation = p.rot + p.vr * sec; p.spr.width = r * 2; p.spr.height = r * 1.4;
      p.spr.alpha = clamp(Math.min(1, u * 5) * (1 - u) * 0.6 * M.dens * (1 + lift * 0.8), 0, 1);
      return true;
    });
  }

  function stepGlints(ms, dt) {
    const G = state.glints, gfx = G.gfx;
    if (!gfx || gfx.destroyed) return;
    // the mockup rolls its chance once a frame at 60 fps
    if (G.list.length < G.max && Math.random() < 1 - Math.pow(1 - G.chance, dt * 60)) {
      const xs = G.poly.map((p) => p[0]), ys = G.poly.map((p) => p[1]);
      let x, y, n = 0;
      do { x = rnd(Math.min(...xs), Math.max(...xs)); y = rnd(Math.min(...ys), Math.max(...ys)); n++; } while (!inPoly(x, y, G.poly) && n < 20);
      const glow = new PIXI.Sprite(softTex); glow.anchor.set(0.5); glow.blendMode = PIXI.BLEND_MODES.ADD; glow.tint = 0xffdc8c;
      state.glowLayer.addChild(glow);
      G.list.push({ x, y, t0: ms, life: rnd(500, 900), s: rnd(5, 10), glow });
    }
    gfx.clear();
    G.list = G.list.filter((q) => {
      const u = (ms - q.t0) / q.life;
      if (u >= 1) { try { q.glow.destroy(); } catch (_) {} return false; }
      const k = Math.sin(u * Math.PI), sz = q.s * k, [x, y] = P(q.x, q.y);
      gfx.beginFill(0xfff0be, 0.9 * k); gfx.drawEllipse(x, y, sz, sz * 0.12); gfx.drawEllipse(x, y, sz * 0.12, sz); gfx.endFill();
      q.glow.position.set(x, y); q.glow.width = q.glow.height = Math.max(0.01, sz * 1.6); q.glow.alpha = 0.5 * k;
      return true;
    });
  }

  function buildBoxMotes(mo) {
    const [x0, y0, x1, y1] = mo.box.map(Number), rs = Array.isArray(mo.respawn) ? mo.respawn.map(Number) : [y1 - 120, y1 + 20];
    const rise = Array.isArray(mo.rise) ? mo.rise.map(Number) : [5, 13], size = Array.isArray(mo.size) ? mo.size.map(Number) : [0.8, 2];
    const color = Number.isFinite(+mo.color) ? +mo.color : 0xffe2a0, list = [];
    for (let i = 0; i < (Number(mo.count) || 64); i++) {
      const sprite = new PIXI.Sprite(mo.glow ? candleTex : dotTex); sprite.anchor.set(0.5); sprite.blendMode = PIXI.BLEND_MODES.ADD; sprite.tint = color;
      const r = rnd(size[0], size[1]); sprite.width = sprite.height = mo.glow ? 2 * r * 2.2 : 2 * r * 16 / 15;
      state.frontLayer.addChild(sprite);
      list.push({ sprite, x: rnd(x0, x1), y: rnd(y0, y1), v: rnd(rise[0], rise[1]), ph: rnd(0, 6.3) });
    }
    state.boxMotes = { list, x0, x1, top: y0 - 30, rs };
  }
  function stepBoxMotes(ms, dt) {
    const B = state.boxMotes;
    for (const m of B.list) {
      if (m.sprite.destroyed) continue;
      m.y -= m.v * dt;
      if (m.y < B.top) { m.y = rnd(B.rs[0], B.rs[1]); m.x = rnd(B.x0, B.x1); }
      const [x, y] = P(m.x + Math.sin(ms / 2100 + m.ph) * 8, m.y);
      m.sprite.position.set(x, y); m.sprite.alpha = clamp(0.35 + 0.3 * Math.sin(ms / 700 + m.ph * 3), 0, 1) * ilook.moteAlpha;
    }
  }

  // Embers (interiors page fxStep/fxFront): 5 a second from a random source, at most 12; each rises 28-60 px/s,
  // drifts +-8 px/s with a small sway, lives 0.9-1.8 s; a glow r x 3, alpha 0.9 x (1 - age), orange, additive.
  function stepEmbers(dt) {
    const E = state.embers; if (!E || !state.frontLayer || state.frontLayer.destroyed || !E.pts.length) return;
    E.t += dt * 5;
    while (E.t > 1) { E.t--; if (E.list.length < 12) { const p = E.pts[(Math.random() * E.pts.length) | 0];
      const sp = new PIXI.Sprite(candleTex); sp.anchor.set(0.5); sp.blendMode = PIXI.BLEND_MODES.ADD; sp.tint = 0xffa64d; state.frontLayer.addChild(sp);
      E.list.push({ sp, x: p[0] + rnd(-14, 14), y: p[1], vx: rnd(-8, 8), vy: rnd(28, 60), t: 0, life: rnd(0.9, 1.8), r: rnd(1.2, 2.4) }); } }
    E.list = E.list.filter((e) => { e.t += dt; if (e.t < e.life && !e.sp.destroyed) return true; try { e.sp.destroy(); } catch (_) {} return false; });
    for (const e of E.list) { e.y -= e.vy * dt; e.x += e.vx * dt + Math.sin(e.t * 5) * 0.3;
      const [x, y] = P(e.x, e.y); e.sp.position.set(x, y); e.sp.width = e.sp.height = e.r * 6; e.sp.alpha = 0.9 * (1 - e.t / e.life); }
  }
  // Rose window light (interiors page fxFront): warm r at x,y and a faint blue r/2 at x-60,y+20, breathing over 2.6 s.
  function buildRose([x, y, r]) {
    const mk = (cx, cy, rr, tint) => { const s = new PIXI.Sprite(candleTex); s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.tint = tint;
      const [px, py] = P(cx, cy); s.position.set(px, py); s.width = s.height = rr * 2; s.alpha = 0; state.frontLayer.addChild(s); return s; };
    state.rose = { warm: mk(x, y, r, 0xffd696), blue: mk(x - 60, y + 20, r * 0.5, 0x96aaff) };
  }
  function stepRose(ms, still) {
    const p = still ? 1 : 0.8 + 0.2 * Math.sin(ms / 2600), on = ilook.rose ? 1 : 0;
    if (state.rose.warm.destroyed) return;
    state.rose.warm.alpha = 0.16 * p * on; state.rose.blue.alpha = 0.08 * p * on;
  }

  // Steam (inn mockup r2): a puff every 0.5-1 s per source, rising 16 px/s and swaying 4 px,
  // growing 4 -> 16 px, alpha 0.2 x sin(pi u) over a 1.8-2.6 s life.
  function buildSteam(points) {
    const pts = points.filter((p) => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map((p) => [+p[0], +p[1]]);
    state.steam = { pts, timers: pts.map(() => Math.random() * 1.2), list: [] };
  }
  function stepSteam(dt) {
    const S = state.steam; if (!S || !state.frontLayer || state.frontLayer.destroyed) return;
    S.pts.forEach((p, i) => {
      S.timers[i] -= dt; if (S.timers[i] > 0) return;
      S.timers[i] = 0.5 + Math.random() * 0.5;
      const sp = new PIXI.Sprite(whiteGlowTex); sp.anchor.set(0.5); sp.tint = 0xfffaf0;
      state.frontLayer.addChild(sp);
      S.list.push({ sp, x: p[0] + (Math.random() * 6 - 3), y: p[1], t: 0, life: 1.8 + Math.random() * 0.8, ph: Math.random() * 6.3 });
    });
    S.list = S.list.filter((q) => {
      q.t += dt;
      if (q.t >= q.life || q.sp.destroyed) { if (!q.sp.destroyed) q.sp.destroy(); return false; }
      q.y -= 16 * dt;
      const u = q.t / q.life, r = 4 + 12 * u, [x, y] = P(q.x + Math.sin(q.t * 2 + q.ph) * 4, q.y);
      q.sp.position.set(x, y); q.sp.width = q.sp.height = r * 2; q.sp.alpha = 0.2 * Math.sin(Math.PI * u);
      return true;
    });
  }

  function build() {
    teardown();
    const scene = canvas?.scene;
    const cfg = readCfg(scene);
    if (!cfg) return;
    state.cfg = cfg;
    makeTextures();
    const still = reduceMotion();

    // glows
    state.glowLayer = layer(SORT_BEHIND);
    (cfg.glows ?? []).map(glowEntry).filter((e) => e && Number.isFinite(e.x) && Number.isFinite(e.y) && e.r > 0).forEach((e, i) => {
      const { x, y, r } = e;
      const s = new PIXI.Sprite(e.color !== null && e.color !== undefined ? whiteGlowTex : glowTex);
      s.anchor.set(0.5); s.width = s.height = r * 2; s.position.set(x, y);
      s.blendMode = PIXI.BLEND_MODES.ADD;
      if (e.color !== null && e.color !== undefined) s.tint = e.color;
      state.glowLayer.addChild(s);
      state.glows.push({ s, x, y, i, tile: bobOffset(x, y), flicker: e.flicker === true, peak: e.alpha, wave: e.wave });
    });

    // candles (Treasure Hoard), behind the tokens; the kept state from the last Set Ambience
    state.fireScale = Number.isFinite(+cfg.candles?.fireScale) ? +cfg.candles.fireScale : 1.15;
    if (cfg.candles && Array.isArray(cfg.candles.items) && cfg.candles.front !== true) buildCandles(scene, cfg.candles);

    // gas held at a ward line (Sealed Cavern Camp mockup), behind the tokens
    if (!still && cfg.held && Array.isArray(cfg.held.edge) && cfg.held.edge.length >= 2) buildHeld(cfg.held);

    // the cloud sea (Sacrificial Altar mockup), still for reduced motion
    if (cfg.clouds && Array.isArray(cfg.clouds.sheets) && cfg.clouds.sheets.length) {
      try { buildCloudSheets(cfg.clouds); } catch (e) { console.warn(TAG, "cloud sheets failed", e); }
    } else if (cfg.clouds && Array.isArray(cfg.clouds.layers) && cfg.clouds.layers.length) buildClouds(scene, cfg.clouds, state.buildId);

    // mist puffs out of the holes, under the tiles
    if (!still && cfg.mist && Array.isArray(cfg.mist.polys) && cfg.mist.polys.some(polyOk)) buildMist(cfg.mist);

    // light shafts from the top edge
    if (cfg.shafts && Array.isArray(cfg.shafts.items)) {
      const d = canvas.dimensions, sh = cfg.shafts;
      const num3 = (v) => (Array.isArray(v) && v.every((q) => Number.isFinite(+q)) ? v.map(Number) : null);
      const pulse = num3(sh.pulse), sway = num3(sh.sway);
      for (const it of cfg.shafts.items) {
        // [x, w, phase], or [x, w, lean, phase] with its own lean
        const [x, w] = it, own = it.length >= 4, lean = own ? +it[2] : (Number.isFinite(+sh.lean) ? +sh.lean : -150), ph = +(own ? it[3] : it[2]) || 0;
        const plane = new PIXI.SimplePlane(sh.linear ? linShaftTex : shaftTex, 2, 2);
        plane.blendMode = PIXI.BLEND_MODES.ADD; plane.tint = Number.isFinite(+sh.color) ? +sh.color : 0xdccdff;
        state.glowLayer.addChild(plane);
        state.shafts.push({ plane, x: d.sceneX + +x, top: d.sceneY, w: +w || 80, ph, len: +sh.length || 820, lean, alpha: Number.isFinite(+sh.alpha) ? +sh.alpha : 0.1, pulse, sway });
      }
    }

    // gold glints on the hoard, behind the tokens
    if (!still && cfg.glints && polyOk(cfg.glints.poly)) {
      const gl = cfg.glints, gfx = new PIXI.Graphics(); gfx.blendMode = PIXI.BLEND_MODES.ADD; state.glowLayer.addChild(gfx);
      state.glints = { poly: gl.poly.map(([x, y]) => [+x, +y]), max: Number(gl.max) || 9, chance: Number.isFinite(+gl.chance) ? +gl.chance : 0.08, list: [], gfx };
    }

    // motes and sparks
    state.frontLayer = layer(SORT_FRONT);
    if (cfg.candles && Array.isArray(cfg.candles.items) && cfg.candles.front === true) buildCandles(scene, cfg.candles);
    if (!still && Array.isArray(cfg.embers) && cfg.embers.length) state.embers = { pts: cfg.embers.filter((p) => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map((p) => [+p[0], +p[1]]), t: 0, list: [] };
    if (Array.isArray(cfg.rose) && cfg.rose.length === 3) buildRose(cfg.rose.map(Number));
    if (!still && Array.isArray(cfg.steam) && cfg.steam.length) buildSteam(cfg.steam);
    if (!still && cfg.motes && Array.isArray(cfg.motes.box) && cfg.motes.box.length === 4) buildBoxMotes(cfg.motes);
    else if (!still && cfg.motes) {
      if (cfg.motes.fromMist) loadMistCandidates(scene, state.buildId);
      for (let i = 0; i < (Number(cfg.motes.count) || 70); i++) {
        const sprite = new PIXI.Sprite(dotTex);
        sprite.anchor.set(0.5); sprite.blendMode = PIXI.BLEND_MODES.ADD;
        state.frontLayer.addChild(sprite);
        const m = { sprite }; seedMote(m, true); state.motes.push(m);
      }
    }

    // wisps
    if (!still && cfg.wisps) {
      const d = canvas.dimensions;
      const r = { x: d.sceneX, y: d.sceneY, w: d.sceneWidth, h: d.sceneHeight };
      const geom = new PIXI.Geometry()
        .addAttribute("aVertexPosition", [r.x, r.y, r.x + r.w, r.y, r.x + r.w, r.y + r.h, r.x, r.y + r.h], 2)
        .addIndex([0, 1, 2, 0, 2, 3]);
      const shader = PIXI.Shader.from(WISP_VERT, WISP_FRAG, { uCam: [0, 0], uMap: [r.w, r.h], uTime: 0, uAlpha: Number(cfg.wisps.alpha) || 0.2 });
      const mesh = new PIXI.Mesh(geom, shader);
      mesh.elevation = 0; mesh.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS; mesh.sort = SORT_FRONT + 1;
      mesh.eventMode = "none";
      canvas.primary.addChild(mesh);
      state.wisp = mesh;
    }

    // spores, belches, drips (Underground Decor)
    if (!still && (cfg.spores || cfg.puffs || cfg.drips)) {
      makeParticleTextures();
      if (cfg.puffs || (cfg.drips && !pointDrips(cfg)) || sporeList(cfg).some((s) => s.preset === "gas")) loadCandidates(scene, state.buildId);
      if (cfg.drips) { state.dripGfx = new PIXI.Graphics(); state.glowLayer.addChild(state.dripGfx); }
    }

    // looping decor clips (pixelfx exports)
    if (!still && Array.isArray(cfg.clips) && cfg.clips.length) loadClips(cfg.clips, state.buildId);

    state.last = performance.now();
    state.tick = tick;
    canvas.app.ticker.add(state.tick);
  }

  // One looping webm as a sprite with its own <video> (a clone of Foundry's cached
  // texture, so nothing else that shows this file is yanked around).
  async function loopSprite(url, id) {
    const tex = await loadTexture(url);
    const src = tex?.baseTexture?.resource?.source;
    if (id !== state.buildId || !(src instanceof HTMLVideoElement) || !game.video?.cloneTexture) return null;
    const texture = await game.video.cloneTexture(src);
    const video = texture?.baseTexture?.resource?.source;
    if (id !== state.buildId || !video) { try { texture?.destroy(true); } catch (_) {} return null; }
    video.muted = true; video.loop = true;
    state.clipVideos.push(video); state.clipTextures.push(texture);
    return { sprite: new PIXI.Sprite(texture), video };
  }

  async function loadClips(list, id) {
    for (const c of list) {
      const parts = c.src
        ? [{ url: c.src, front: c.front !== false, add: c.blend === "add" }]
        : [{ url: `${c.base}_back.webm`, front: false }, { url: `${c.base}_front.webm`, front: true }, { url: `${c.base}_light.webm`, front: true, add: true }];
      try {
        const made = (await Promise.all(parts.map(async (p) => ({ p, s: await loopSprite(p.url, id) })))).filter((m) => m.s);
        if (id !== state.buildId) return;
        for (const { p, s } of made) {
          const tex = s.sprite.texture, w = Number(c.w) || tex.width;
          s.sprite.anchor.set(0.5, 1);
          s.sprite.width = w; s.sprite.height = w * (tex.height / (tex.width || 1));
          s.sprite.position.set(Number(c.x) || 0, Number(c.y) || 0);
          s.sprite.alpha = c.alpha ?? 1;
          if (p.add) s.sprite.blendMode = PIXI.BLEND_MODES.ADD;
          (p.front ? state.frontLayer : state.glowLayer)?.addChild(s.sprite);
        }
        // start the layers of one clip together so they stay in step
        for (const { s } of made) { try { s.video.currentTime = 0; } catch (_) {} s.video.play().catch(() => {}); }
      } catch (e) { console.warn(TAG, "clip failed", c, e); }
    }
  }

  // The mock's stepParticles + drawFx, on PIXI sprites. Map px throughout.
  function stepUnderground(dt, v) {
    const cfg = state.cfg;

    // spores (in front of tokens), one or more presets
    for (const entry of sporeList(cfg)) {
    const sp = SPORE[entry.preset];
    if (state.spores.filter((q) => q.preset === entry.preset).length < sp.cap && Math.random() < dt * sp.rate) {
      let p = null;
      const pts = Array.isArray(entry.points) ? entry.points : [];
      if (sp.anywhere) p = [v.x + rnd(-0.5, 0.5) * v.w, v.y + rnd(-0.5, 0.5) * v.h];
      else if (sp.fromPoints > 0) {
        const [jx, jy] = sp.jitter ?? [20, 10];
        if (pts.length && Math.random() < sp.fromPoints) { const c = pts[(Math.random() * pts.length) | 0]; p = [c[0] + rnd(-jx, jx), c[1] + rnd(-jy, jy)]; }
        else if (sp.fromPoints < 1) p = [v.x + rnd(-0.5, 0.5) * v.w, v.y + rnd(-0.5, 0.5) * v.h];
      } else p = pickCand(v);
      if (p) {
        const s = new PIXI.Sprite(sporeTex);
        s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.ADD; s.tint = sp.color;
        state.frontLayer.addChild(s);
        s.width = s.height = sp.size ? rnd(sp.size[0], sp.size[1]) : rnd(1.4, 3.2) * 3.2 * 2;
        const life = sp.life ?? [3.5, 7];
        state.spores.push({ s, x: p[0], y: p[1], vy: rnd(sp.vy[0], sp.vy[1]), ph: rnd(0, 6.28), life: 0, max: rnd(life[0], life[1]),
          fadeOut: !!sp.fadeOut, preset: entry.preset, peak: sp.alpha ?? 0.75, sway: sp.sway ?? 8 });
      }
    }
    }
    state.spores = state.spores.filter((p) => {
      p.life += dt; p.y -= p.vy * dt; p.x += Math.sin(p.life * 1.3 + p.ph) * p.sway * dt;
      if (p.life >= p.max) { p.s.destroy(); return false; }
      const k = p.life / p.max;
      p.s.position.set(p.x, p.y);
      p.s.alpha = p.fadeOut
        ? Math.max(0, Math.min(1, (1 - k) * 1.6) * (0.75 + 0.25 * Math.sin(p.life * 13 + p.ph)))
        : Math.max(0, Math.sin(Math.PI * k) * (0.55 + 0.45 * Math.sin(p.life * 5 + p.ph)) * p.peak);
      return true;
    });

    // gas belches (behind tokens)
    if (cfg.puffs) {
      state.puffT -= dt;
      if (state.puffT <= 0) {
        state.puffT = rnd(0.7, 1.8);
        const p = pickCand(v);
        if (p) {
          const s = new PIXI.Sprite(puffTex);
          s.anchor.set(0.5); s.blendMode = PIXI.BLEND_MODES.SCREEN;
          state.glowLayer.addChild(s);
          state.puffs.push({ s, x: p[0], y: p[1], r: rnd(50, 130), life: 0, max: rnd(4.5, 7), vy: rnd(28, 55) });
        }
      }
    }
    state.puffs = state.puffs.filter((p) => {
      p.life += dt; p.y -= p.vy * dt;
      if (p.life >= p.max) { p.s.destroy(); return false; }
      const k = p.life / p.max, rr = p.r * (0.6 + 1.1 * k);
      p.s.position.set(p.x, p.y); p.s.width = rr * 2; p.s.height = rr * 1.6;
      p.s.alpha = Math.sin(Math.PI * k) * 0.24;
      return true;
    });

    // drips + rings (behind tokens)
    const gfx = state.dripGfx;
    if (cfg.drips && gfx && !gfx.destroyed) {
      state.dripT -= dt;
      const pd = pointDrips(cfg);
      if (state.dripT <= 0) {
        state.dripT = rnd(1.0, 2.6);
        if (pd) {
          // From a ceiling point, landing fall[0]..fall[1] px lower (Cave Dwelling mockup).
          const c = pd.points[(Math.random() * pd.points.length) | 0], f = Array.isArray(pd.fall) ? pd.fall : [160, 360];
          const x = c[0] + rnd(-20, 20), y0 = c[1], y = y0 + rnd(f[0], f[1]);
          if (inView(v, x, y)) state.drips.push({ x, y, y0, life: 0, fallT: 0.45, dust: pd.land === "dust" });
        } else { const p = pickCand(v); if (p) state.drips.push({ x: p[0], y: p[1], y0: p[1] - 140, life: 0, fallT: 0.35 }); }
      }
      gfx.clear();
      state.drips = state.drips.filter((d) => {
        d.life += dt;
        if (d.life >= d.fallT + 1.85) return false;
        if (d.life < d.fallT) {
          const k = d.life / d.fallT, y = d.y0 + (d.y - d.y0) * k * k;
          gfx.lineStyle(1.4, 0xc8cdff, 0.55); gfx.moveTo(d.x, y - 9); gfx.lineTo(d.x, y);
        } else if (d.dust) {
          const k = (d.life - d.fallT) / 1.2;
          if (k < 1) { const r = 8 + 18 * k; gfx.lineStyle(0); gfx.beginFill(0xbeaac8, 0.3 * (1 - k)); gfx.drawEllipse(d.x, d.y, r, r * 0.45); gfx.endFill(); }
        } else {
          for (let i = 0; i < 2; i++) {
            const k = (d.life - 0.35 - i * 0.28) / 1.6; if (k <= 0 || k >= 1) continue;
            const rx = 4 + 30 * k;
            gfx.lineStyle(1.2, 0xbec3ff, 0.42 * (1 - k)); gfx.drawEllipse(d.x, d.y, rx, rx * 0.42);
          }
        }
        return true;
      });
    }
  }

  function tick() {
    try {
      const now = performance.now();
      const dt = Math.min(0.05, (now - state.last) / 1000);
      state.last = now;
      if (document.visibilityState === "hidden") return;
      const t = (now - state.t0) / 1000;
      const still = reduceMotion();

      for (const g of state.glows) {
        if (g.wave) {
          const [w, ph = 0, min = 0, pw = 1] = g.wave;
          const k = still ? 0.5 : Math.pow(0.5 + 0.5 * Math.sin(t * w - ph), pw);
          g.s.alpha = (g.peak ?? 0.42) * (min + (1 - min) * k);
        } else if (g.flicker) {
          g.s.alpha = (g.peak ?? 0.42) * (still ? 0.85 : flick(t, g.i));
        } else {
          const a = still ? 0.16 : 0.16 + 0.12 * Math.sin(t * (1.1 + (g.i % 5) * 0.17) + g.i * 1.9);
          g.s.alpha = g.peak !== null && g.peak !== undefined ? g.peak * (a + 0.12) / 0.4 : a + 0.12;
        }
        const tile = g.tile;
        const by = tile?.mesh ? tile.mesh.y - (tile.document.y + tile.document.height / 2) : 0;
        g.s.y = g.y + by;
      }

      for (const m of state.motes) {
        m.y -= m.vy * dt;
        m.x += Math.sin(t * m.sw + m.ph) * MOTE.sway * dt;
        m.life -= dt;
        if (m.life <= 0) seedMote(m, false);
        const u = m.life / m.max, fade = Math.min(1, u * 3) * Math.min(1, (1 - u) * 4), tw = 0.6 + 0.4 * Math.sin(t * 5 + m.ph * 3);
        m.sprite.position.set(m.x, m.y);
        m.sprite.alpha = (m.ember ? 0.8 : m.sig ? MOTE.sigilAlpha : m.alpha ?? MOTE.alpha) * fade * tw;
      }

      placeClouds(t);
      const ms = t * 1000;
      if (state.candles.length) stepCandles(ms, still);
      if (!still && state.mist) stepMist(ms);
      if (!still && state.glints) stepGlints(ms, dt);
      if (!still && state.boxMotes) stepBoxMotes(ms, dt);
      if (!still && state.steam) stepSteam(dt);
      if (!still && state.embers) stepEmbers(dt);
      if (state.rose) stepRose(ms, still);

      for (const s of state.shafts) {
        if (s.plane.destroyed) continue;
        // pulse/sway given: the hoard mockup's own (alpha x (base + swing sin), no 1.6 gain)
        const a = s.pulse
          ? s.alpha * (still ? s.pulse[1] : s.pulse[1] + s.pulse[2] * Math.sin(t / s.pulse[0] + s.ph)) / 1.6
          : still ? s.alpha : s.alpha * (0.5 + 0.5 * (0.5 + 0.5 * Math.sin(t / 2.6 + s.ph)));
        const sway = still ? 0 : s.sway ? Math.sin(t / s.sway[0] + s.ph) * s.sway[1] : Math.sin(t / 5.2 + s.ph) * 18, bx = s.x + s.lean + sway, by = s.top + s.len, w1 = s.w * 2.4;
        const buf = s.plane.geometry.getBuffer("aVertexPosition");
        buf.data.set([s.x - s.w / 2, s.top, s.x + s.w / 2, s.top, bx - w1 / 2, by, bx + w1 / 2, by]);
        buf.update();
        s.plane.alpha = a * 1.6;
      }

      if (!still && state.glowLayer && state.frontLayer) stepUnderground(dt, view());
      if (state.held) stepHeld(dt, t);

      if (state.wisp && !state.wisp.destroyed) {
        const un = state.wisp.shader.uniforms;
        un.uCam[0] = canvas.stage.pivot.x - canvas.dimensions.sceneX;
        un.uCam[1] = canvas.stage.pivot.y - canvas.dimensions.sceneY;
        un.uTime = t;
      }
    } catch (e) {
      console.warn(TAG, "Frame failed; ambience off until the scene is redrawn.", e);
      teardown();
    }
  }

  // A silent map (scene flag silentBgm: true, the suspended bridge, user 12-12): no music, only its
  // ambience. A map with no playlist leaves the last map's track playing (Foundry only starts music,
  // never stops it on arrival), so the active GM fades the music out here. The map's ambience (storm
  // thunder, map-storm.js) plays on the environment channel and is untouched.
  async function silenceMusic() {
    try {
      const scene = canvas?.scene;
      if (scene?.flags?.[MODULE_ID]?.silentBgm !== true) return;
      if (!game.user?.isGM || (game.users?.activeGM && game.users.activeGM.id !== game.user.id)) return;
      for (const p of [...(game.playlists?.playing ?? [])]) {
        for (const ps of p.sounds.filter((x) => x.playing)) { try { ps.sound?.fade?.(0, { duration: 1200 }); } catch (_) { /* fade is cosmetic */ } }
        await new Promise((r) => setTimeout(r, 1200));
        if (canvas?.scene?.id === scene.id) await p.stopAll();
      }
    } catch (e) { console.warn(TAG, "silent map: could not stop the music", e); }
  }

  Hooks.on("canvasReady", () => { try { build(); } catch (e) { console.warn(TAG, "build failed", e); } silenceMusic(); });
  Hooks.on("canvasTearDown", () => teardown());
  Hooks.on("updateScene", (scene, change) => {
    // After the update settles: the same update may also redraw the canvas.
    if (scene?.id === canvas?.scene?.id && change?.flags?.[MODULE_ID]?.[FLAG] !== undefined) {
      setTimeout(() => { try { if (canvas?.ready) build(); } catch (e) { console.warn(TAG, "build failed", e); } }, 250);
    }
  });

  // The kept candle state changed (Set Ambience, on the GM): adopt it without a rebuild.
  Hooks.on("updateScene", (scene, change) => {
    const k = change?.flags?.[MODULE_ID]?.ambienceState?.candles;
    if (scene?.id !== canvas?.scene?.id || !k || state.candleTween) return;
    if (Number.isFinite(+k.level)) state.candleNow.level = +k.level;
    if (Number.isFinite(+k.violet)) state.candleNow.violet = +k.violet;
  });

  window.oni.MapAmbience = {
    installed: true, rebuild: build, FLAG,
    /** Tween this map's candles to { level, violet } over seconds (this client only). */
    setCandles,
    /** Interior look for the time of day (painted-look.js): { level, radius, moteAlpha, rose }. Kept across rebuilds. */
    setInteriorLook: ({ level, radius, moteAlpha, rose } = {}) => {
      if (Number.isFinite(+radius)) ilook.candleRadius = +radius;
      if (Number.isFinite(+moteAlpha)) ilook.moteAlpha = +moteAlpha;
      if (rose !== undefined) ilook.rose = !!rose;
      if (Number.isFinite(+level)) { ilook.level = +level; if (state.candles.length && state.cfg?.candles?.interior) state.candleNow.level = +level; }
    },
    /** The candles right now: { level, violet }, or null on a map without them. */
    candles: () => (state.candles.length ? { ...state.candleNow } : null),
    /** A lightning strike's light on the clouds right now, 0..1 (map-storm.js, every frame of a strike). */
    setFlash: (v) => { state.flash = Math.max(0, Math.min(1.5, Number(v) || 0)); }
  };
  console.debug(TAG, "Installed. API: window.oni.MapAmbience");
})();
