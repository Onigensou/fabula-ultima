/**
 * Fabula Ultima Companion - Map darkness decor (dark rooms lit by painted sources)
 * Foundry VTT v12
 *
 * File:
 * scripts/map-system/map-darkness.js
 *
 * What this does:
 * - Draws the walk-map decor of the approved Fafnir Castle story-beats mockup (r8,
 *   skill-check-kit/events/fafnir-story/ev.js, function buildDark) from one scene flag,
 *   ported number for number. Every position and size is in % of the map, as in the mockup:
 *     flags.fabula-ultima-companion.mapDark = {
 *       a: 0.84,                                       darkness over the whole map (tokens too)
 *       lights: [{ x, y, r, ry, rot, a }]              holes cut in the darkness: soft ellipses,
 *                                                      r (and ry) in % of the map WIDTH, rot in deg
 *       glows:  [{ x, y, r, c: "rgba(..)", anim }]     coloured glows over it, blend screen;
 *                                                      anim "flicker" (default, a candle), "pulse"
 *                                                      (slow breathing, out of step), "glint" (a
 *                                                      short sparkle); each glow also lifts the dark
 *       motes:  [{ n, x1, x2, y1, y2, c }]             specks drifting up inside a box
 *       shafts: [{ x, y, w, h, rot, d, c }]            soft light shafts from a window, rotated
 *                                                      round their top centre (side windows)
 *       drips:  [{ x, y, land }]                       drops falling to land, rings spreading
 *       storm:  { wins: [{ x, y, r }], every: [min, max] s, first: ms, screen: 0.14, thunder: 0.3 }
 *                                                      lightning in a window, a faint flash over
 *                                                      the map, thunder 0.7 s later (volume)
 *     }
 * - All of it sits over the tokens, as the mockup layered it: the party dims in the dark and
 *   lights up in a pool of light.
 *
 * Client-only, writes nothing. Reduced-motion players get the darkness and still glows only.
 */

(() => {
  const TAG = "[ONI][MapDarkness]";
  const MODULE_ID = "fabula-ultima-companion";
  const FLAG = "mapDark";
  const SORT = 1000000 - 50;     // just under map-ambience's front layer (SORT.OVER_TOKENS)
  const THUNDER = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Sound/Soundboard/Thunder3.ogg";

  window.oni = window.oni || {};
  if (window.oni.MapDarkness?.installed) return;

  const reduceMotion = () => matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  const state = { root: null, tick: null, items: [], timers: [], buildId: 0, textures: [] };

  // ---- small helpers ----
  function parseColor(c, fallback = [255, 255, 255, 1]) {
    if (typeof c !== "string") return fallback;
    let m = c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/i);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    m = c.match(/^#([0-9a-f]{6})$/i);
    if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
    return fallback;
  }
  const rgbNum = (rgb) => (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  // CSS ease-in-out, close enough per keyframe segment
  const ease = (t) => t * t * (3 - 2 * t);
  // CSS keyframes [offset, ...values] sampled at f in 0..1
  function frames(kf, f) {
    for (let i = 1; i < kf.length; i++) {
      if (f <= kf[i][0]) {
        const a = kf[i - 1], b = kf[i], span = b[0] - a[0] || 1, t = ease((f - a[0]) / span);
        return a.slice(1).map((v, j) => v + (b[j + 1] - v) * t);
      }
    }
    return kf[kf.length - 1].slice(1);
  }
  // CSS "animation: dur delay infinite alternate" -> 0..1
  function alternate(t, dur, delay) {
    const p = (t - delay) / dur, k = Math.floor(p), f = p - k;
    return (((k % 2) + 2) % 2) ? 1 - f : f;
  }
  // keyframes from ev.js (xpfl, xppu, xpgl): [offset, opacity, scale]
  const KF = {
    flicker: [[0, 0.75, 0.96], [0.4, 1, 1.04], [0.7, 0.82, 0.99], [1, 0.95, 1.02]],
    pulse: [[0, 0.35, 0.92], [1, 1, 1.08]],
    glint: [[0, 0, 0.4], [0.8, 0, 0.4], [0.9, 1, 1], [1, 0, 0.5]]
  };

  function canvasTexture(w, h, draw) {
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    draw(cv.getContext("2d"), w, h);
    const tex = PIXI.Texture.from(cv);
    state.textures.push(tex);
    return tex;
  }
  // radial-gradient(circle, c 0%, transparent 70%) on a white base: colour comes from tint/alpha
  let glowTex = null;
  function getGlowTex() {
    if (glowTex && !glowTex.baseTexture?.destroyed) return glowTex;
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const g = cv.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64 * 0.7);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    glowTex = PIXI.Texture.from(cv);
    return glowTex;
  }

  function teardown() {
    if (state.tick) { try { canvas.app.ticker.remove(state.tick); } catch (_) {} state.tick = null; }
    for (const t of state.timers) clearTimeout(t);
    state.timers = [];
    try { state.root?.parent?.removeChild(state.root); state.root?.destroy({ children: true }); } catch (_) {}
    for (const t of state.textures) { try { t.destroy(true); } catch (_) {} }
    state.textures = []; state.root = null; state.items = []; state.buildId++;
  }

  function readCfg(scene) {
    const raw = scene?.flags?.[MODULE_ID]?.[FLAG];
    return raw && typeof raw === "object" ? raw : null;
  }

  function build() {
    teardown();
    const scene = canvas?.scene;
    const D = readCfg(scene);
    if (!D) return;
    const id = state.buildId;
    const dims = canvas.dimensions;
    const W = dims.sceneWidth, H = dims.sceneHeight, X0 = dims.sceneX, Y0 = dims.sceneY;
    const px = (x) => X0 + x / 100 * W, py = (y) => Y0 + y / 100 * H;
    const still = reduceMotion();

    const root = new PIXI.Container();
    root.elevation = 0; root.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS; root.sort = SORT; root.eventMode = "none";
    canvas.primary.addChild(root);
    state.root = root;

    // 1. the darkness with its light holes (ev.js buildDark, canvas 2D as drawn there)
    const holes = [...(D.lights || []), ...(D.glows || []).map((o) => ({ x: o.x, y: o.y, r: o.r * 1.5, a: 0.6 }))];
    const scale = Math.min(1, 2048 / Math.max(W, H));
    const dark = new PIXI.Sprite(canvasTexture(Math.round(W * scale), Math.round(H * scale), (g, w, h) => {
      g.fillStyle = D.c || `rgba(6,3,14,${Number(D.a) || 0})`; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "destination-out";
      for (const l of holes) {
        g.save(); g.translate(l.x / 100 * w, l.y / 100 * h); g.rotate((l.rot || 0) * Math.PI / 180); g.scale(1, (l.ry || l.r) / l.r);
        const R = l.r / 100 * w, a = l.a ?? 0.9, gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
        gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(0.55, `rgba(0,0,0,${a * 0.6})`); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill(); g.restore();
      }
    }));
    dark.position.set(X0, Y0); dark.width = W; dark.height = H;
    root.addChild(dark);

    // 2. glows
    (D.glows || []).forEach((o, i) => {
      const anim = o.anim === "glint" ? "glint" : o.anim === "pulse" ? "pulse" : "flicker";
      const dur = anim === "glint" ? 3.4 + i % 3 : anim === "pulse" ? 3.2 + (i % 5) * 0.45 : 1.1 + (i % 4) * 0.23;
      const delay = anim === "pulse" ? -((i * 1.3) % 4) : (i * 0.37) % 2;
      const col = parseColor(o.c);
      const s = new PIXI.Sprite(getGlowTex());
      s.anchor.set(0.5); s.tint = rgbNum(col); s.blendMode = PIXI.BLEND_MODES.SCREEN;
      s.position.set(px(o.x), py(o.y));
      const d = 2 * o.r / 100 * W;
      root.addChild(s);
      state.items.push({ kind: "glow", s, d, base: col[3], anim, dur, delay });
      s.width = s.height = d; s.alpha = col[3] * frames(KF[anim], 0)[0];
    });

    // 3. shafts (side windows): linear gradient down, faded at both sides, blurred, rotated round the top
    for (const l of D.shafts || []) {
      const col = parseColor(l.c || "rgba(200,185,255,.2)");
      const tex = canvasTexture(64, 256, (g, w, h) => {
        g.filter = "blur(6px)";
        const v = g.createLinearGradient(0, 0, 0, h);
        v.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},${col[3]})`); v.addColorStop(0.85, `rgba(${col[0]},${col[1]},${col[2]},0)`);
        g.fillStyle = v; g.fillRect(8, 0, w - 16, h);
        g.globalCompositeOperation = "destination-in"; g.filter = "none";
        const m = g.createLinearGradient(0, 0, w, 0);
        m.addColorStop(0, "rgba(0,0,0,0)"); m.addColorStop(0.35, "rgba(0,0,0,1)"); m.addColorStop(0.65, "rgba(0,0,0,1)"); m.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = m; g.fillRect(0, 0, w, h);
      });
      const s = new PIXI.Sprite(tex);
      s.anchor.set(0.5, 0); s.blendMode = PIXI.BLEND_MODES.SCREEN;
      s.position.set(px(l.x), py(l.y)); s.width = l.w / 100 * W; s.height = l.h / 100 * H; s.rotation = (l.rot || 0) * Math.PI / 180;
      root.addChild(s);
      state.items.push({ kind: "shaft", s, delay: l.d || 0 });
    }

    // the faint flash over the map for a strike
    const flash = new PIXI.Graphics();
    flash.beginFill(0xb9a0ff, 1).drawRect(X0 - 200, Y0 - 200, W + 400, H + 400).endFill();
    flash.alpha = 0; root.addChild(flash);
    state.flash = { g: flash, t0: -1, peak: 0 };

    if (!still) {
      // 4. motes: 3 px dots, a soft halo, 6-13 s each, rising 36 px with a sideways drift
      const dot = canvasTexture(16, 16, (g) => { const gr = g.createRadialGradient(8, 8, 0, 8, 8, 8); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 16, 16); });
      for (const m of D.motes || []) {
        const col = parseColor(m.c || "#e6dcff");
        for (let i = 0; i < (m.n || 0); i++) {
          const s = new PIXI.Sprite(dot); s.anchor.set(0.5); s.width = s.height = 8; s.tint = rgbNum(col); s.blendMode = PIXI.BLEND_MODES.ADD;
          const x = px(m.x1 + Math.random() * (m.x2 - m.x1)), y = py(m.y1 + Math.random() * (m.y2 - m.y1)), dur = 6 + Math.random() * 7;
          root.addChild(s);
          state.items.push({ kind: "mote", s, x, y, dur, off: Math.random() * dur, dx: Math.random() * 40 - 20 });
        }
      }

      // 5. drips
      if (Array.isArray(D.drips) && D.drips.length) {
        const gfx = new PIXI.Graphics(); root.addChild(gfx);
        state.drips = { gfx, live: [] };
        const drip = () => {
          if (id !== state.buildId) return;
          const p = D.drips[Math.floor(Math.random() * D.drips.length)];
          const fall = (p.land - p.y) / 100 * H;
          state.drips.live.push({ x: px(p.x), y0: py(p.y), y1: py(p.land), t0: performance.now(), dur: 380 + fall * 1.6, ring: -1 });
          state.timers.push(setTimeout(drip, 900 + Math.random() * 2200));
        };
        state.timers.push(setTimeout(drip, 1200));
      } else state.drips = null;

      // 6. storm in the windows
      if (D.storm && Array.isArray(D.storm.wins) && D.storm.wins.length) {
        const st = D.storm;
        const strike = () => {
          if (id !== state.buildId) return;
          const w = st.wins[Math.floor(Math.random() * st.wins.length)];
          const s = new PIXI.Sprite(getGlowTex()); s.anchor.set(0.5); s.tint = 0xd7c3ff; s.blendMode = PIXI.BLEND_MODES.SCREEN;
          s.position.set(px(w.x), py(w.y)); s.width = s.height = 2 * w.r / 100 * W; s.alpha = 0;
          root.addChild(s);
          state.items.push({ kind: "strike", s, t0: performance.now() });
          if (st.screen) { state.flash.t0 = performance.now(); state.flash.peak = +st.screen; }
          if (st.thunder) state.timers.push(setTimeout(() => {
            if (id !== state.buildId) return;
            try { foundry.audio.AudioHelper.play({ src: THUNDER, volume: +st.thunder, loop: false, channel: "environment" }, false); } catch (_) {}
          }, 700));
          const ev = Array.isArray(st.every) ? st.every : [10, 18];
          state.timers.push(setTimeout(strike, (ev[0] + Math.random() * (ev[1] - ev[0])) * 1000));
        };
        state.timers.push(setTimeout(strike, st.first || 4000));
      }
    }

    state.tick = () => frame(still);
    canvas.app.ticker.add(state.tick);
  }

  // strike keyframes (ev.js): opacity 0, 1 @.08, .25 @.2, .9 @.3, 0 @1 over 900 ms
  const STRIKE = [[0, 0], [0.08, 1], [0.2, 0.25], [0.3, 0.9], [1, 0]];

  function frame(still) {
    if (document.hidden || !state.root) return;
    try {
      const now = performance.now(), t = now / 1000;
      for (let i = state.items.length - 1; i >= 0; i--) {
        const it = state.items[i];
        if (it.kind === "glow") {
          if (still) continue;
          const [op, sc] = frames(KF[it.anim], alternate(t, it.dur, it.delay));
          it.s.alpha = it.base * op; it.s.width = it.s.height = it.d * sc;
        } else if (it.kind === "shaft") {
          if (still) { it.s.alpha = 0.8; continue; }
          it.s.alpha = 0.65 + 0.35 * ease(alternate(t, 6, it.delay));
        } else if (it.kind === "mote") {
          const f = (((t + it.off) % it.dur) / it.dur);
          const op = f < 0.2 ? f / 0.2 * 0.8 : f < 0.8 ? 0.8 - (f - 0.2) / 0.6 * 0.2 : 0.6 * (1 - (f - 0.8) / 0.2);
          it.s.alpha = op; it.s.position.set(it.x + it.dx * f, it.y - 36 * f);
        } else if (it.kind === "strike") {
          const f = (now - it.t0) / 900;
          if (f >= 1) { try { it.s.parent?.removeChild(it.s); it.s.destroy(); } catch (_) {} state.items.splice(i, 1); continue; }
          it.s.alpha = frames(STRIKE.map(([o, v]) => [o, v]), f)[0];
        }
      }
      const fl = state.flash;
      if (fl && fl.t0 >= 0) { const f = (now - fl.t0) / 600; fl.g.alpha = f >= 1 ? 0 : fl.peak * (1 - f); if (f >= 1) fl.t0 = -1; }
      const dr = state.drips;
      if (dr) {
        const g = dr.gfx; g.clear();
        dr.live = dr.live.filter((d) => {
          const e = now - d.t0;
          if (e < d.dur) {
            const f = e / d.dur, k = f * f;   // cubic-bezier(.5,0,1,1): accelerating
            g.beginFill(0xc9a2ff, 1).drawEllipse(d.x, d.y0 + (d.y1 - d.y0) * k, 1.5, 3.5).endFill();
            return true;
          }
          const r = (e - d.dur) / 700;
          if (r >= 1) return false;
          const s = 0.2 + 1.4 * r;
          g.lineStyle(1.5, 0xc8a0ff, 0.75 * (1 - r)).drawEllipse(d.x, d.y1, 11 * s, 4 * s); g.lineStyle(0);
          return true;
        });
      }
    } catch (e) {
      console.warn(TAG, "Frame failed; darkness decor off until the scene is redrawn.", e);
      teardown();
    }
  }

  Hooks.on("canvasReady", () => { try { build(); } catch (e) { console.warn(TAG, "build failed", e); } });
  Hooks.on("canvasTearDown", () => teardown());
  Hooks.on("updateScene", (scene, change) => {
    if (scene?.id === canvas?.scene?.id && change?.flags?.[MODULE_ID]?.[FLAG] !== undefined) {
      setTimeout(() => { try { if (canvas?.ready) build(); } catch (e) { console.warn(TAG, "build failed", e); } }, 250);
    }
  });

  window.oni.MapDarkness = { installed: true, rebuild: build, FLAG };
  console.debug(TAG, "Installed. API: window.oni.MapDarkness");
})();
