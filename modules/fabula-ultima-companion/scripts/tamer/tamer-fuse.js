/**
 * Tamer — tm_fuse, the Hybridization fusion on the class page (approved mockup anim/tamer.js def("tm_fuse"), round 2:
 * "the creatures' own sprites, no cards"). The move-engine game runtime draws on the battle board, not inside a Party Menu
 * window, so this is a HAND PORT of the move's DOM host path (TF_GAME.host = the panel element): same beats, same approved
 * tune defaults, same sounds. Beats: Two creatures (ring fades in, parents rise facing each other) → Pulled together (circle in,
 * whiten, motes, white flash) → ◆ The new creature (stands up out of the light, jelly settle, the name field opens).
 * playFuse(host, { a, b, fused }) → resolves after the hold (arts: { src, rgb }). Respects prefers-reduced-motion (skips to the end).
 */
const T = { rise: 460, gap: 170, pull: 1200, turns: 1, white: 0.9, motes: 26, born: 560, size: 100, hold: 900 };
const BRASS = "214,170,90", LIGHT = "255,222,150", WHITE = "255,250,236";
const ATT_RGB = { eager: "255,178,64", angry: "232,56,72", sneaky: "168,104,255", scared: "140,212,255" };
const FORGE = "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/";
const SFX = { Up1: "Sound/Soundboard/Up1.ogg", BattleCursor_2: "Sound/BattleCursor_2.wav", Magic3: "Sound/Soundboard/Magic3.ogg", Absorb1: "Sound/Soundboard/Absorb1.ogg",
  Flash2: "Sound/Soundboard/Flash2.ogg", Raise1: "Sound/Soundboard/Raise1.ogg", Success_4: "Sound/success_4.wav" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lerp = (a, b, t) => a + (b - a) * t;
const E = { outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2, in: (t) => t * t, inCubic: (t) => t * t * t, outCubic: (t) => 1 - (1 - t) ** 3, sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2, lin: (t) => t };
const tween = (ms, ease, fn) => new Promise((res) => { const t0 = performance.now(); const step = (now) => { const u = Math.min(1, (now - t0) / ms); fn(ease(u)); if (u < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
function sfx(k, vol = 0.3) {
  try { const src = FORGE + SFX[k].split("/").map(encodeURIComponent).join("/"); (foundry.audio?.AudioHelper ?? globalThis.AudioHelper)?.play?.({ src, volume: Math.min(1, vol * 0.75), autoplay: true, loop: false }, false); } catch { /* */ }
}
const el = (p, css) => { const d = document.createElement("div"); Object.assign(d.style, { position: "absolute", pointerEvents: "none" }, css); p.appendChild(d); return d; };
function spr(root, art, x, y, h, dir, rgb) {
  const isVid = /\.webm$/i.test(art.src ?? "");
  const m = document.createElement(isVid ? "video" : "img");
  if (isVid) { m.autoplay = true; m.loop = true; m.muted = true; m.playsInline = true; }
  m.src = art.src; Object.assign(m.style, { position: "absolute", left: "0", bottom: "0", height: `${h}px`, width: "auto", maxWidth: "none", maxHeight: "none", border: "0", imageRendering: "pixelated", transform: `translateX(-50%) scaleX(${dir * (art.nat || -1) * -1})`, filter: `drop-shadow(0 0 2px rgba(${rgb},1)) drop-shadow(0 0 10px rgba(${rgb},.7))` });
  const w = el(root, { left: `${x}px`, top: `${y}px`, width: "0", height: "0", zIndex: 3, transformOrigin: "50% 100%" }); w.appendChild(m);
  const S = { el: w, m, x, y, h, rgb, art, sx: 1, sy: 1, op: 1, dir };
  S.set = (o) => { Object.assign(S, o); w.style.left = `${S.x}px`; w.style.top = `${S.y}px`; w.style.zIndex = S.z ?? 3; w.style.opacity = S.op; w.style.transform = `scale(${S.sx},${S.sy})`;
    m.style.transform = `translateX(-50%) scaleX(${S.dir * (art.nat || -1) * -1})`; };
  return S;
}
/** host: the class page's fusion panel element. a / b / fused: { src, nat, rgb | attitude } */
export async function playFuse(host, { a, b, fused, keep = 0 } = {}) {
  if (!host || !a?.src || !b?.src || !fused?.src) return;
  const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const Wd = host.clientWidth || 600, Hd = host.clientHeight || 360, k = T.size / 100, cx = Wd / 2, fy = Hd * 0.66, h = 190 * k * Math.min(1, Hd / 420);
  const root = el(host, { inset: "0", zIndex: 20, overflow: "hidden" });
  const rgbA = a.rgb ?? ATT_RGB[a.attitude] ?? LIGHT, rgbB = b.rgb ?? ATT_RGB[b.attitude] ?? LIGHT, rgbN = fused.rgb ?? ATT_RGB[fused.attitude] ?? (keep ? rgbB : rgbA);
  // the floor ring with the four attitude marks
  const R = 230 * k * Math.min(1, Wd / 640);
  const ring = el(root, { left: `${cx - R}px`, top: `${fy - R * 0.3}px`, width: `${2 * R}px`, height: `${R * 0.6}px`, borderRadius: "50%", border: `3px solid rgba(${BRASS},.9)`,
    boxShadow: `0 0 22px rgba(${LIGHT},.35), inset 0 0 30px rgba(${LIGHT},.18)`, opacity: 0, zIndex: 1 });
  Object.values(ATT_RGB).forEach((rgb, i) => { const an = -Math.PI / 4 + i * Math.PI / 2; el(ring, { left: `${R - 5 + Math.cos(an) * (R - 2)}px`, top: `${R * 0.3 - 5 + Math.sin(an) * (R * 0.3 - 2)}px`, width: "10px", height: "10px", transform: "rotate(45deg)", background: `rgb(${rgb})` }); });
  // motes canvas
  const cv = document.createElement("canvas"); cv.width = Wd; cv.height = Hd; Object.assign(cv.style, { position: "absolute", left: "0", top: "0", zIndex: 5, pointerEvents: "none" }); root.appendChild(cv);
  const c2 = cv.getContext("2d"), P = []; let on = true;
  (function loop(last) { requestAnimationFrame((now) => { const dt = Math.min(48, now - (last || now)); c2.clearRect(0, 0, Wd, Hd); c2.globalCompositeOperation = "lighter";
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.t += dt; if (p.t >= p.life) { P.splice(i, 1); continue; } p.draw(c2, p.t / p.life); }
    if (on) loop(now); }); })();
  const glow = (c, x, y, r, rgb, al) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${al})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };
  const mote = (from, to, rgb, ms) => { const sz = 2.5 + Math.random() * 2.5, x0 = from.x + (Math.random() * 60 - 30), y0 = from.y + (Math.random() * 90 - 50), del = Math.random() * ms * 0.3;
    P.push({ t: 0, life: ms, draw: (c, u) => { const v = Math.max(0, (u * ms - del) / (ms - del)); if (v <= 0) return; const e = E.inCubic(v), x = lerp(x0, to.x, e), y = lerp(y0, to.y, e), al = Math.sin(v * Math.PI);
      glow(c, x, y, sz * 3, rgb, 0.6 * al); c.fillStyle = `rgba(${WHITE},${al})`; c.fillRect(x - sz / 2, y - sz / 2, sz, sz); } }); };
  try {
    if (reduce) { await wait(50); return; }
    // 1. Two creatures
    tween(260, E.sine, (u) => { ring.style.opacity = u; });
    const g = T.gap * k * Math.min(1, Wd / 640);
    const A = spr(root, a, cx - g, fy, h, 1, rgbA), B = spr(root, b, cx + g, fy, h, -1, rgbB);
    A.set({ sy: 0.05, op: 0 }); B.set({ sy: 0.05, op: 0 }); sfx("Up1", 0.28); await wait(140);
    for (const [S, rgb] of [[A, rgbA], [B, rgbB]]) for (let i = 0; i < 10; i++) mote({ x: S.x, y: fy + 10 }, { x: S.x + (Math.random() * 28 - 14), y: fy - h * (0.2 + Math.random() * 0.7) }, rgb, 500);
    await tween(T.rise, E.outBack, (u) => { for (const S of [A, B]) S.set({ sy: Math.max(0.05, u), op: Math.min(1, u * 2) }); });
    sfx("BattleCursor_2", 0.26); await wait(160);
    // 2. Pulled together
    sfx("Magic3", 0.25); sfx("Absorb1", 0.2);
    const mid = { x: cx, y: fy - h * 0.5 };
    (async () => { for (let i = 0; i < T.motes; i++) { const S = i % 2 ? B : A; mote({ x: S.x, y: S.y - S.h * 0.5 }, mid, S.rgb, 520); await wait(T.pull / Math.max(1, T.motes)); } })();
    await tween(T.pull, E.in, (u) => { const an = Math.PI + u * T.turns * Math.PI * 2, r = g * (1 - E.inCubic(u)), sq = 0.28;
      for (const [S, s0] of [[A, 1], [B, -1]]) { const nx = cx + s0 * Math.cos(an) * r, ny = fy + s0 * Math.sin(an) * r * sq, dir = Math.sign(cx - nx) || s0;
        S.set({ x: nx, y: ny, z: ny > fy ? 4 : 3, dir, sx: 1 - 0.15 * u, sy: 1 - 0.15 * u });
        S.m.style.filter = `drop-shadow(0 0 ${2 + 8 * u}px rgba(${S.rgb},1)) drop-shadow(0 0 ${10 + 20 * u}px rgba(${S.rgb},.8)) brightness(${1 + 2.6 * T.white * u}) saturate(${1 - T.white * u})`; }
      ring.style.boxShadow = `0 0 ${22 + 40 * u}px rgba(${LIGHT},${0.35 + 0.45 * u}), inset 0 0 ${30 + 30 * u}px rgba(${LIGHT},${0.18 + 0.35 * u})`; });
    const fl = el(root, { left: "0", top: "0", width: "100%", height: "100%", background: "#fff", opacity: 0, zIndex: 9 }); sfx("Flash2", 0.32);
    P.push({ t: 0, life: 520, draw: (c, u) => glow(c, mid.x, mid.y, 60 + 260 * E.outCubic(u), LIGHT, 0.9 * (1 - u)) });
    await tween(70, E.outCubic, (u) => { fl.style.opacity = 0.92 * u; }); A.el.remove(); B.el.remove();
    tween(340, E.sine, (u) => { fl.style.opacity = 0.92 * (1 - u); }).then(() => fl.remove()); await wait(160);
    // 3. ◆ The new creature
    const N = spr(root, fused, cx, fy, h * 1.1, -1, rgbN); N.set({ sy: 0.1 }); N.m.style.filter = "brightness(3.5) saturate(0)"; sfx("Raise1", 0.3);
    await tween(T.born * 0.45, E.outCubic, (u) => N.set({ sy: Math.max(0.1, u * 1.08) })); sfx("Success_4", 0.35);
    for (let i = 0; i < 14; i++) { const an = Math.random() * Math.PI * 2, d = (60 + Math.random() * 100) * k;
      P.push({ t: 0, life: 700, draw: (c, u) => { const e = E.outCubic(u), x = cx + Math.cos(an) * d * e, y = fy - h * 0.5 + Math.sin(an) * d * e * 0.6, al = 1 - u; glow(c, x, y, 8, rgbN, 0.8 * al); c.fillStyle = `rgba(${WHITE},${al})`; c.fillRect(x - 2, y - 2, 4, 4); } }); }
    tween(T.born, E.lin, (u) => { const j = Math.exp(-u * 6) * Math.sin(u * 26) * 0.12; N.set({ sx: 1 + j, sy: 1.08 * (1 - u) + u - j });
      N.m.style.filter = `brightness(${1 + 2.5 * (1 - E.outCubic(Math.min(1, u * 1.6)))}) saturate(${Math.min(1, u * 1.6)}) drop-shadow(0 0 2px rgba(${rgbN},1)) drop-shadow(0 0 10px rgba(${rgbN},.7))`; });
    const nf = el(root, { left: `${cx}px`, top: `${fy + 26 * k}px`, width: "0px", height: "26px", border: `2px solid rgb(${BRASS})`, borderRadius: "5px", background: "rgba(20,16,24,.92)", transform: "translateX(-50%)", zIndex: 6, overflow: "hidden" });
    el(nf, { left: "8px", top: "5px", width: "2px", height: "14px", background: "rgb(240,230,205)" });
    await wait(T.born * 0.55); sfx("BattleCursor_2", 0.2); await tween(260, E.outBack, (u) => { nf.style.width = `${170 * k * u}px`; });
    await wait(T.hold);
  } finally { on = false; root.remove(); }
}

/**
 * The fusion on its own stage, over the whole Party Menu (Tamer demo 12-19: the class page redraws when the stock changes,
 * which threw the in-window host away mid-animation, so only the sounds were left). A fixed layer on <body>: the menu dims
 * behind it, tm_fuse plays at full size in a centred stage (same beats, sounds, tune), then the layer fades out onto the
 * page underneath, already showing the result. Nothing in the menu can cut it off.
 */
export async function playFuseStage(arts = {}) {
  const fade = (node, from, to, ms) => tween(ms, E.sine, (u) => { node.style.opacity = String(lerp(from, to, u)); });
  const layer = document.createElement("div");
  layer.className = "fu-tm-fusestage";
  Object.assign(layer.style, { position: "fixed", inset: "0", zIndex: "100000", pointerEvents: "auto", opacity: "0",
    background: "radial-gradient(ellipse at 50% 62%, rgba(40,30,60,.9), rgba(6,4,10,.97) 70%)" });
  // the whole screen is the stage: the white flash fills it, the ring + creatures stand at the centre
  const host = el(layer, { inset: "0", overflow: "hidden" });
  document.body.appendChild(layer);
  try {
    await fade(layer, 0, 1, 220);
    await playFuse(host, arts);
  } catch (e) { console.warn("[FU Tamer] fuse stage", e); }
  finally { await fade(layer, Number(layer.style.opacity) || 1, 0, 260).catch(() => {}); layer.remove(); }
}
