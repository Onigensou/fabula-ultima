/**
 * Fabula Ultima Companion - A token sealed in midair (Princess Hilde's prison)
 * Foundry VTT v12
 *
 * File:
 * scripts/map-system/token-seal.js
 *
 * What this does:
 * - A token flagged `flags.fabula-ultima-companion.sealed = { ground, prison }`
 *   hangs in the air and drifts a few px up and down; `ground` (map y) puts a
 *   soft shadow on the floor under it, and `prison: true` draws a violet seal
 *   round it: a dashed rune ring turning under its feet, a glowing bubble and
 *   six sparks rising. Drawn the way the approved Fafnir Encounter mockup draws
 *   Hilde (mockup-src/fafnir.js hildeFloat, drawHildeShadow, drawPrison), with
 *   the same numbers, scaled by the token's depth factor.
 *
 * Client-only and visual: the token document never moves. The float is an
 * offset laid over wherever Foundry last put the mesh (sprite-facing-runtime.js
 * applySway does the same). Reduced-motion players see it still; a hidden tab
 * skips the work.
 */

(() => {
  const TAG = "[ONI][TokenSeal]";
  const MODULE_ID = "fabula-ultima-companion";
  const FLAG = "sealed";
  const SORT_BEHIND = -100000;   // event-worldFx.js SORT.BEHIND_TOKENS

  window.oni = window.oni || {};
  if (window.oni.TokenSeal?.installed) return;

  // The mockup's numbers (t in ms). Float: 4 + 4 sin(t / 700) px up.
  const SEAL = {
    float: (t) => 4 + Math.sin(t / 700) * 4,
    shadow: { rx: 24, ry: 7, alpha: 0.28, color: 0x1a0d24, liftFade: 16 },
    // the prison, in px at depth 1, measured from the feet of the floating sprite
    ring: { dy: -2, rx: 38, ry: 11, width: 1.6, dash: 7, gap: 5, speed: 40, color: 0xbe8cff, alpha: 0.55, pulse: 0.25 },
    bubble: { r: 46, inner: 0.55, edge: 0.85, color: 0xaa78ff, alpha: 0.22, pulse: 0.12 },
    sparks: { count: 6, rx: 36, ry: 10, lift: 50, size: 3, color: 0xdcbeff, alpha: 0.6 },
    pulseMs: 600
  };
  const reduceMotion = () => matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  const depth = () => globalThis.__ONI_DEPTH_INDEX__ ?? null;

  const state = { recs: new Map(), tickerFn: null, t0: performance.now(), bubbleTex: null };

  function readSeal(doc) {
    const raw = doc?.flags?.[MODULE_ID]?.[FLAG];
    if (!raw || typeof raw !== "object") return null;
    const ground = Number(raw.ground);
    return { ground: Number.isFinite(ground) ? ground : null, prison: raw.prison === true };
  }

  // The bubble: transparent inside, a violet band near the rim, fading out at it
  // (the mockup's radial gradient from 0.55 r to r, peaking 0.85 of the way out).
  function bubbleTexture() {
    if (state.bubbleTex) return state.bubbleTex;
    const n = 256, c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d"), r = n / 2;
    const gr = g.createRadialGradient(r, r, r * SEAL.bubble.inner, r, r, r);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    // like the mockup's stop: 0.85 of the way from the inner circle to the rim
    gr.addColorStop(SEAL.bubble.edge, "rgba(255,255,255,1)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fill();
    state.bubbleTex = PIXI.Texture.from(c);
    return state.bubbleTex;
  }

  function build(token, seal) {
    const rec = { token, seal, dy: 0, lastX: null, lastY: null, shadow: null, prison: null };
    if (seal.ground !== null) {
      const s = new PIXI.Graphics();
      s.elevation = 0; s.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS; s.sort = SORT_BEHIND; s.eventMode = "none";
      canvas.primary.addChild(s);
      rec.shadow = s;
    }
    if (seal.prison) {
      const box = new PIXI.Container();
      box.elevation = 0; box.sortLayer = PrimaryCanvasGroup.SORT_LAYERS.TOKENS; box.eventMode = "none";
      const bubble = new PIXI.Sprite(bubbleTexture());
      bubble.anchor.set(0.5); bubble.tint = SEAL.bubble.color; bubble.blendMode = PIXI.BLEND_MODES.ADD;
      bubble.width = bubble.height = SEAL.bubble.r * 2;
      const lines = new PIXI.Graphics(); lines.blendMode = PIXI.BLEND_MODES.ADD;
      box.addChild(bubble, lines);
      canvas.primary.addChild(box);
      rec.prison = { box, bubble, lines };
    }
    return rec;
  }

  function destroyRec(rec) {
    for (const c of [rec.shadow, rec.prison?.box]) { try { c?.parent?.removeChild(c); c?.destroy({ children: true }); } catch (_) {} }
    const mesh = rec.token?.mesh;
    if (mesh && !mesh.destroyed && rec.lastY !== null && Math.abs(mesh.position.y - rec.lastY) < 1e-6) mesh.position.y = rec.lastY - rec.dy;
  }

  function collect() {
    for (const rec of state.recs.values()) destroyRec(rec);
    state.recs.clear();
    for (const token of canvas?.tokens?.placeables ?? []) {
      const seal = readSeal(token.document);
      if (seal) state.recs.set(token.id, build(token, seal));
    }
    if (state.recs.size && !state.tickerFn) {
      state.tickerFn = tick;
      canvas.app.ticker.add(state.tickerFn);
    } else if (!state.recs.size && state.tickerFn) {
      canvas.app.ticker.remove(state.tickerFn);
      state.tickerFn = null;
    }
  }

  // A dashed ellipse, the dashes running round it by `offset` px (the mockup's lineDashOffset).
  function dashedEllipse(gfx, cx, cy, rx, ry, dash, gap, offset) {
    const steps = 160, per = dash + gap;
    let along = 0, px = cx + rx, py = cy;
    for (let i = 1; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2, x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      const seg = Math.hypot(x - px, y - py), mid = (((along + seg / 2 + offset) % per) + per) % per;
      if (mid < dash) { gfx.moveTo(px, py); gfx.lineTo(x, y); }
      along += seg; px = x; py = y;
    }
  }

  function tick() {
    try {
      if (document.visibilityState === "hidden") return;
      const still = reduceMotion();
      const t = still ? 0 : performance.now() - state.t0;
      const D = depth();
      for (const rec of state.recs.values()) {
        const { token } = rec, mesh = token?.mesh;
        if (!mesh || mesh.destroyed) continue;
        const show = token.visible && mesh.visible && mesh.renderable !== false && mesh.alpha > 0.01;
        // the float: an offset over wherever Foundry last put the mesh
        const ours = rec.lastY !== null && Math.abs(mesh.position.y - rec.lastY) < 1e-6 && Math.abs(mesh.position.x - rec.lastX) < 1e-6;
        const baseY = ours ? mesh.position.y - rec.dy : mesh.position.y;
        const lift = SEAL.float(t);
        rec.dy = -lift;
        rec.lastX = mesh.position.x;
        rec.lastY = baseY + rec.dy;
        mesh.position.y = rec.lastY;

        const f = D?.factorForToken?.(token) ?? 1;
        const h = Math.abs(mesh.height), feetX = mesh.position.x, feetY = mesh.position.y + h * (1 - mesh.anchor.y);

        if (rec.shadow) {
          const s = rec.shadow, k = 1 - lift / SEAL.shadow.liftFade, fg = D?.factorAtY?.(rec.seal.ground) ?? 1;
          s.clear();
          s.visible = show;
          s.beginFill(SEAL.shadow.color, SEAL.shadow.alpha * k);
          s.drawEllipse(token.center.x, rec.seal.ground, SEAL.shadow.rx * fg, SEAL.shadow.ry * fg);
          s.endFill();
        }

        if (rec.prison) {
          const { box, bubble, lines } = rec.prison, p = 0.5 + 0.5 * Math.sin(t / SEAL.pulseMs);
          box.visible = show;
          box.sort = (mesh.sort ?? 0) + 0.01;
          box.position.set(feetX, feetY);
          box.scale.set(f);
          // the bubble round the body (its height at depth 1), the ring under the feet
          const bodyH = h / (f || 1);
          bubble.position.set(0, -bodyH / 2);
          bubble.alpha = SEAL.bubble.alpha + SEAL.bubble.pulse * p;
          lines.clear();
          const R = SEAL.ring;
          lines.lineStyle({ width: R.width, color: R.color, alpha: R.alpha + R.pulse * p });
          dashedEllipse(lines, 0, R.dy, R.rx, R.ry, R.dash, R.gap, t / R.speed);
          lines.lineStyle(0);
          const S = SEAL.sparks;
          for (let i = 0; i < S.count; i++) {
            const a = t / 1400 + i * Math.PI / 3, rise = (t / 20 + i * 17) % S.lift;
            const x = Math.cos(a) * S.rx, y = R.dy + Math.sin(a) * S.ry - S.ry - rise;
            lines.beginFill(S.color, S.alpha * (1 - rise / S.lift));
            lines.drawRect(x - S.size / 2, y - S.size / 2, S.size, S.size);
            lines.endFill();
          }
        }
      }
    } catch (e) {
      console.warn(TAG, "Seal frame failed; stopping.", e);
      try { canvas.app.ticker.remove(state.tickerFn); } catch (_) {}
      state.tickerFn = null;
    }
  }

  Hooks.on("canvasReady", () => {
    if (state.tickerFn) { try { canvas.app.ticker.remove(state.tickerFn); } catch (_) {} state.tickerFn = null; }
    state.recs.clear();
    collect();
  });
  Hooks.on("canvasTearDown", () => { for (const rec of state.recs.values()) destroyRec(rec); state.recs.clear(); });
  for (const hook of ["createToken", "deleteToken"]) {
    Hooks.on(hook, (doc) => { if (doc?.parent?.id === canvas?.scene?.id) setTimeout(collect, 0); });
  }
  Hooks.on("updateToken", (doc, change) => {
    if (doc?.parent?.id === canvas?.scene?.id && change?.flags?.[MODULE_ID]?.[FLAG] !== undefined) setTimeout(collect, 0);
  });

  window.oni.TokenSeal = { installed: true, collect, FLAG, SEAL };
  console.debug(TAG, "Installed. API: window.oni.TokenSeal");
})();
