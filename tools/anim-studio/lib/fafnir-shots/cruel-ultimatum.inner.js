// Zero Power: Cruel Ultimatum — ONE CUT (inner script, runs on every client).
// A direct port of the approved mockup (Fafnir Action Shots, revision 30):
// the same tracks, the same numbers. cfg.element = 'bolt' | 'fire'.
// No backticks anywhere in this file (it is embedded in a String.raw template).
const cfg = ctx.params.cfg || {};
const A = ctx.params.assets || {};
const el = cfg.element === 'fire' ? 'fire' : 'bolt';
const caster = ctx.casterToken;
const targets = (ctx.targetTokens || []).filter((t) => t && t.center);
if (!caster || !targets.length) { oni.fireDone(); return; }

const tokens = { faf: { token: caster, art: A.casterArt || null, shadow: A.casterShadow || null, foot: cfg.casterFoot || 0.905, nativeDir: -1, hurt: null } };
const TG = [];
targets.forEach((t, i) => { const k = 't' + i; TG.push(k); tokens[k] = { token: t, foot: cfg.partyFoot || 0.97 }; });
const tl = oni.timeline({
  tokens,
  images: Object.assign({ sky: A.skyImg, cutin: A.cutinImg, portrait: A.portraitImg }, A.valley || {}),
  clips: A.clips || {},
  // her sheet's Leap / Fly sprite rows win; the bundled redraws are the fallback
  poses: { faf: { crouch: { prop: 'sprite_leap', url: A.crouchArt, foot: 0.985 }, air: { prop: 'sprite_fly', url: A.airArt, foot: 0.985 } } },
  hurtFor: (name) => (A.hurtBase ? A.hurtBase + encodeURIComponent(name) + '/' + encodeURIComponent(name) + '_Hurt.webm' : null),
});
await tl.load();

const E = tl.E, seg = tl.seg, lerp = tl.lerp, clamp01 = tl.clamp01, rng = tl.rng;
const TOK = tl.TOK, IMG = tl.IMG, feet = tl.feet, STAGE = tl.STAGE, REST = tl.REST, D = tl.draw;
const T = []; const m = tl.mk(T);
const F = TOK.faf; const ff = feet(F); const dir = F.dir || 1;
// everyone on the targets' side: a single-target Fire still rattles the friends beside the victim
const sideOf = (k) => TOK[k] && TOK[k].token && TOK[k].token.document ? TOK[k].token.document.disposition : null;
const SIDE = TG.concat(Object.keys(TOK).filter((k) => k !== 'faf' && !TG.includes(k) && sideOf(k) != null && sideOf(k) === sideOf(TG[0]) && sideOf(k) !== sideOf('faf')));
// damage sprites as decoded frames, so the silhouettes match the pose exactly; they load while the storm holds, the looping video stands in until then
const HURTF = {}; const SOLID = new Map();
const sizeOf = (i) => ({ w: i.videoWidth || i.naturalWidth || i.width || 2, h: i.videoHeight || i.naturalHeight || i.height || 2 });
// one flat colour from the opaque pixels only (a soft shadow painted into a hurt clip stays out)
const solidFrame = (f, rgb) => { const key = rgb.join(); let o = SOLID.get(f); if (o && o[key]) return o[key]; const q = sizeOf(f), c = document.createElement('canvas'); c.width = q.w; c.height = q.h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(f, 0, 0); try { const id = x.getImageData(0, 0, q.w, q.h), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = d[i + 3] > 170 ? 255 : 0; } x.putImageData(id, 0, 0); } catch (e) { x.globalCompositeOperation = 'source-in'; x.fillStyle = 'rgb(' + key + ')'; x.fillRect(0, 0, q.w, q.h); } if (!o) { o = {}; SOLID.set(f, o); } o[key] = c; return c; };
const hurtArt = (k, t) => { const L = HURTF[k]; return L ? L.frames[Math.floor((t % L.dur) / L.dur * L.frames.length) % L.frames.length] : null; };
const loadHurt = async () => { for (const k of (el === 'fire' ? [TG[0]] : TG)) { try { const t = TOK[k].token; let url = String((t.actor && t.actor.system && t.actor.system.props && t.actor.system.props.sprite_hurt) || '').trim(); if (!url && A.hurtBase) url = A.hurtBase + encodeURIComponent(t.name) + '/' + encodeURIComponent(t.name) + '_Hurt.webm'; if (!url) continue; const d = await tl.decode(url, { fps: 15 }); if (!d || !d.frames || !d.frames.some(Boolean)) continue; for (const f of d.frames) { if (!f) continue; solidFrame(f, [0, 0, 0]); solidFrame(f, [255, 255, 255]); await new Promise((ok) => setTimeout(ok, 30)); } HURTF[k] = d; } catch (e) { console.warn('[Cruel Ultimatum] damage sprite frames failed', k, e); } } };
let hurtAsked = false; m.hold(7600, 20000, () => { if (!hurtAsked) { hurtAsked = true; loadHurt(); } });
// the new portrait: turned to face the way the art slides; the far wing tip is cropped in the drawing, so its last 6% fades
const PORTRAIT = (() => { const a = IMG.portrait; if (!a) return null; const q = sizeOf(a), c = document.createElement('canvas'); c.width = q.w; c.height = q.h; const x = c.getContext('2d'); x.translate(q.w, 0); x.scale(-1, 1); x.drawImage(a, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0); const f = x.createLinearGradient(q.w * 0.94, 0, q.w * 0.995, 0); f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)'); x.globalCompositeOperation = 'destination-in'; x.fillStyle = f; x.fillRect(0, 0, q.w, q.h); return c; })();
// a copy whose near edge (where her body is cropped) dissolves over the given share of the width
let EXITC = null; const exitEdge = (a, share) => { if (share <= 0.002) return a; const c = EXITC || (EXITC = document.createElement('canvas')); if (c.width !== a.width || c.height !== a.height) { c.width = a.width; c.height = a.height; } const x = c.getContext('2d'); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, c.width, c.height); x.drawImage(a, 0, 0); const f = x.createLinearGradient(0, 0, a.width * share, 0); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, '#000'); x.globalCompositeOperation = 'destination-in'; x.fillStyle = f; x.fillRect(0, 0, c.width, c.height); return c; };
// the party centroid (the mockup's 1700 x 600 over the two PCs)
const PC = { x: TG.reduce((s, k) => s + TOK[k].x, 0) / TG.length, y: TG.reduce((s, k) => s + TOK[k].y, 0) / TG.length };

/* ───────── the cutaway ───────── */
const col = el === 'bolt' ? '#c9a5ff' : '#ffb070', flashC = el === 'bolt' ? '#cfa8ff' : '#ffd9a0';
const PX = (g) => g.H / 788;
const GAP = 0.6;
const PANf = () => { const img = IMG.sky; const V = tl.view(); if (!img) return 1.25; const W = V.W, H = V.H; const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height; const s = Math.max(W / iw, H / ih) * 1.16; return 0.5 + ih * s / H / 2 - 0.015 + GAP; };
// P00 portrait cut-in (0-1600): slides in from her own side at full screen height, holds, and leaves ahead of her while fading
m.beat(0, 'zero power cut-in'); m.dim(0, 180, 0.55); m.undim(1340, 260, 0.55);
m.hold(0, 1600, (tl2, S) => { S.screen.push({ draw: (g) => {
  g.save(); if (dir < 0) { g.translate(g.W, 0); g.scale(-1, 1); }   // she stands on the right: the whole move is mirrored
  const a = PORTRAIT; if (a) { const h = g.H * 1.02, w = h * a.width / a.height, x0 = -g.H * 0.01, y = -g.H * 0.01;
    if (tl2 < 1240) g.drawImage(a, lerp(-w, x0, E.outC(seg(tl2, 0, 340))), y, w, h);
    else { const u = clamp01((tl2 - 1240) / 360), c = exitEdge(a, 0.45 * E.outQ(clamp01(u / 0.45))); g.globalAlpha = 1 - E.sine(clamp01((u - 0.25) / 0.75)); g.drawImage(c, x0 + g.W * 0.62 * Math.pow(u, 1.45), y, w, h); } }
  else { const art = tl.art('faf'); if (art) { const k = tl2 < 340 ? E.outC(tl2 / 340) : tl2 < 1240 ? 1 : 1 - E.inQ((tl2 - 1240) / 340); const h = g.H * 0.9, w = h * F.w / F.h, x = lerp(-w, g.W * 0.09, k), y = g.H * 0.84 - h; g.translate(x + w, y); g.scale(-1, 1); g.drawImage(art, 0, 0, w, h); } }
  g.restore(); } }); });
// P01 the operator closes on her
m.cam(1600, 900, { cx: F.x + 120 * dir, cy: F.y - 40, zoom: 1.25 }); m.beat(1600, 'the camera closes on her');
// P02 crouch -> jolt (dust, the ground shakes, the party is knocked into their hurt poses) -> hover -> climb; the camera FOLLOWS her
m.tw(3000, 300, (u, S) => { S.tok.faf.pose = 'crouch'; S.tok.faf.sy = 1 - 0.05 * E.outQ(u); S.tok.faf.dy = 6 * u; });
m.dust(3300, F.x, ff.y + 10, 1000, 'takeoff'); m.beat(3300, 'take-off · the ground shakes');
m.shake(3300, 900, 22); m.hold(3300, 4900, (tl2, S) => { for (const k of SIDE) S.tok[k].hurt = true; });
m.tw(3300, 340, (u, S) => { const k = E.outC(u); S.tok.faf.pose = 'air'; S.tok.faf.sy = 0.95 + 0.17 * k; S.tok.faf.sx = 1 - 0.06 * k; S.tok.faf.dy = 6 - 230 * k; });
m.hold(3640, 5840, (tl2, S) => { S.tok.faf.pose = 'air'; });
m.hold(3640, 4740, (tl2, S) => { S.tok.faf.sy = 1; S.tok.faf.sx = 1; S.tok.faf.dy = -224 + Math.sin(tl2 / 1000 * 1.1 * Math.PI * 2) * 10; });
m.hold(3640, 6900, (tl2, S) => { const abs = tl2 + 3640; S.cam = { cx: F.x + 120 * dir, cy: F.y - 40 - 190, zoom: lerp(1.25, 1, E.sine(seg(abs, 4740, 6600))) }; });
m.tw(4740, 1300, (u, S) => { const k = E.inQ(u); const bob = Math.sin((1100 + u * 1300) / 1000 * 1.1 * Math.PI * 2) * 10 * (1 - k); S.tok.faf.sy = 1 + 0.1 * k; S.tok.faf.dy = -224 + bob - 1400 * k; });
// P03 ONE MOVE up: the board slides down out of frame while the sky slides in from above, the speed-line wipe hiding the seam
m.beat(5300, 'she rockets up · the camera races after her');
m.hold(5840, 23600, (tl2, S) => { S.tok.faf.hidden = true; });
m.hold(4740, 6900, (tl2, S) => { const u = seg(tl2, 0, 2160); const p = E.ioC(u); S._panV = (u < 0.5 ? 12 * u * u : 12 * (1 - u) * (1 - u)) / 3; const PAN = PANf(); S.panY = p * PAN; S._skyOy = (p - 1) * PAN; S._pan = p; S.dim = Math.max(S.dim, 0.75 * E.inQ(p)); S.screen.push({ draw: (g) => { const W = g.W, H = g.H; const top = (S.panY || 0) * H; const f = H * 0.32; const b = g.createLinearGradient(0, top - 2, 0, top + f); b.addColorStop(0, 'rgba(5,3,10,1)'); b.addColorStop(0.35, 'rgba(5,3,10,.85)'); b.addColorStop(1, 'rgba(5,3,10,0)'); g.save(); g.fillStyle = b; g.fillRect(0, top - H, W, H + f); g.restore(); } }); });
m.hold(6900, 18250, (tl2, S) => { S.hideBoard = true; S._skyOy = 0; });
// P04 the sky: hold on the storm. Strikes on a storm cadence; a slow push-in.
const strikes = [[7300, 1], [8300, 0.8], [9500, 0.9], [10700, 1], [11900, 0.7], [13100, 0.9], [14300, 0.8], [15500, 1], [16700, 0.85]];
const flashAt = (tl2) => { let f = 0; for (const [a, s] of strikes) { const u = tl2 - a; if (u < 0) continue; const env = u < 40 ? u / 40 : u < 90 ? 1 - 0.7 * (u - 40) / 50 : u < 130 ? 0.3 + 0.7 * (u - 90) / 40 : Math.max(0, 1 - (u - 130) / 380); f = Math.max(f, s * env); } return f; };
m.beat(6900, 'the storm');
m.hold(4740, 18300, (tl2, S) => { const abs = tl2 + 4740; const push = 1 + 0.07 * seg(abs, 6900, 17200); const fl = flashAt(abs); const rec = E.ioQ(seg(abs, 17200, 18000));
  S.screen.push({ draw: (g) => { const W = g.W, H = g.H; const oy = (S._skyOy || 0); const pan = S._pan || 0;
    if (Math.abs(oy) > 0.002 && IMG.sky) { D.drawSkyPan(g, IMG.sky, W, H, push * 1.16 * (1 + 0.06 * rec), oy * H, H * 0.34, H * 0.05 * Math.sin(pan * Math.PI), 2.5 * PX(g)); }
    else { g.save(); g.filter = 'blur(' + ((2.5 + 3 * rec) * PX(g)).toFixed(1) + 'px)'; D.drawCover(g, IMG.sky, W, H, push * 1.16 * (1 + 0.06 * rec), 0, oy * H, 1); g.restore(); }
    if (fl > 0) { g.save(); g.globalAlpha = 0.5 * fl; g.fillStyle = col; g.fillRect(0, 0, W, H); g.restore(); }
    const r = rng(71); g.save(); g.globalAlpha = 0.7; for (let i = 0; i < 14; i++) { const x = ((r() * W + (12 + r() * 10) * tl2 / 1000) % (W + 400)) - 200, y = r() * H * 0.6 + oy * H, rx = (140 + r() * 220), ry = rx * 0.35; const gr = g.createRadialGradient(x, y, 0, x, y, rx); gr.addColorStop(0, 'rgba(10,4,20,' + (0.5 + 0.2 * fl) + ')'); gr.addColorStop(1, 'rgba(10,4,20,0)'); g.fillStyle = gr; g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y); g.fillRect(x - rx, y - rx, rx * 2, rx * 2); g.restore(); } g.restore();
    if (Math.abs(oy) < 0.01) { const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, Math.max(W, H) * 0.62); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.7)'); g.fillStyle = v; g.fillRect(0, 0, W, H); }
  } }); });
for (const [a, s] of strikes) { m.hold(a, a + 260, (tl2, S) => { S.shake = Math.max(S.shake, 5 * s * (1 - tl2 / 260)); }); }
// P05 the silhouette fades in, already charging: black at first, lit more and more by the charge at her jaw and by the strikes
m.beat(11000, 'a silhouette in the storm');
m.hold(11000, 18300, (tl2, S) => { const abs = tl2 + 11000; const fade = E.sine(seg(tl2, 0, 3200)); const ch = E.inQ(seg(abs, 13000, 17200)); const fl = flashAt(abs); const rec = E.ioQ(seg(abs, 17200, 18000)); const sc = lerp(1, 0.6, rec);
  const sz = 1.5, px = 0.42 - 0.07 * rec, py0 = 0.70 - 0.09 * rec; const blur = 4 * rec; const fore = 1.25; const top = 0.80, bot = 1.18;
  S.screen.push({ draw: (g) => { const W = g.W, H = g.H; const img = IMG.cutin, dark = tl.tinted('cutin', '#06020c'); if (!img || !dark) return; const py = py0 + (S._skyOy || 0); const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height; const h = H * sz * sc, w = h * iw / ih; const cx = W * px, cy = H * py;
    g.save(); g.globalAlpha = fade; if (blur > 0) g.filter = 'blur(' + (blur * PX(g)).toFixed(1) + 'px)'; D.drawKeystone(g, dark, cx, cy, w, h, top, bot, 56, fore); g.restore();
    const lit = Math.min(1, 0.06 * fade + 0.85 * Math.pow(ch, 1.6) + 0.25 * fl); g.save(); g.globalAlpha = fade * lit; if (blur > 0) g.filter = 'blur(' + (blur * PX(g)).toFixed(1) + 'px)'; D.drawKeystone(g, img, cx, cy, w, h, top, bot, 56, fore); g.restore();
    if (fl > 0) { g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35 * fl * fade; D.drawKeystone(g, tl.tinted('cutin', '#c9a5ff'), cx, cy, w, h, top, bot, 56, fore); g.restore(); }
    const ms = lerp(top, bot, 0.285); S._mouth = { x: cx + (0.58 - 0.5) * w * ms, y: cy - h / 2 + h * Math.pow(0.285, fore), h, sc }; } }); });
// the speed-lines are registered AFTER the sky and the silhouette, so they draw on top of both during the wipe
m.hold(4740, 7500, (tl2, S) => { const abs = tl2 + 4740; const v = abs < 6900 ? (S._panV || 0) : 0; const a = Math.min(1, v * 1.5); if (a <= 0.01) return; S.screen.push({ draw: (g) => D.vlines(g, tl2, Math.min(1, a), col) }); S.shake = Math.max(S.shake, 9 * Math.min(1, a)); });
// P06 the charge, 4.2 s at her jaw, the frame trembling harder as it builds
m.beat(13000, 'she is charging');
const chargeKey = el === 'bolt' ? 'sparkring' : 'fireball';
m.clip(chargeKey, 13000, { screen: { x: 0.5, y: 0.5 }, wh: 0.2, loop: true, hold: 4200, live: (tl2, S) => { if (!S._mouth) return null; const k = E.ioQ(seg(tl2, 0, 3800)); return { x: S._mouth.x, y: S._mouth.y, wh: lerp(0.04, 0.36, k) * (1 + Math.sin(tl2 / 50) * 0.04), rot: el === 'fire' ? -0.5 : 0 }; } });
m.hold(13000, 17200, (tl2, S) => { const k = seg(tl2, 0, 3800); S.shake = Math.max(S.shake, 7 * k); S.screen.push({ draw: (g) => { if (!S._mouth) return; D.glowCircle(g, S._mouth.x, S._mouth.y, g.H * (0.04 + 0.16 * k), el === 'bolt' ? '#dcecff' : '#ffd9a0', 0.5 + 0.4 * k); } }); });
// P07 unleashed: at the lens for 0.8 s
m.beat(17200, 'unleashed');
const ballAt = (tl2, S, g) => { const u = seg(tl2, 0, 800); return { x: lerp(S._mouth.x, g.W * 0.5, E.ioQ(u)), y: lerp(S._mouth.y, g.H * 0.75, E.ioQ(u)), k: E.inQ(u) }; };
if (el === 'bolt') {
  m.clip('thunderball', 17200, { screen: { x: 0.5, y: 0.5 }, wh: 0.7, add: true, tint: '#b48cff', live: (tl2, S) => S._mouth ? { x: S._mouth.x, y: S._mouth.y, wh: 0.7 + 0.3 * seg(tl2, 0, 300) } : null });
  for (const [d, off] of [[0, -0.05], [60, 0], [120, 0.05]]) m.clip('thunder1', 17200 + d, { screen: { x: 0.5, y: 0.5 }, wh: 1, add: true, tint: '#c9a5ff', pivot: { x: 0.5, y: 0.16 }, loop: true, hold: 900 - d, alpha: (u) => u < 0.06 ? u / 0.06 : 1, live: (tl2, S, g) => { if (!S._mouth) return null; const b = ballAt(tl2 + d, S, g); const dx = b.x - S._mouth.x, dy = b.y - S._mouth.y; const len = Math.hypot(dx, dy) + g.H * lerp(0.15, 1.4, b.k); const dh = len / (0.858 - 0.16); const jitter = Math.sin((tl2 + d) / 37) * 0.04; return { x: S._mouth.x, y: S._mouth.y, wh: dh / g.H, rot: Math.atan2(dy, dx) - Math.PI / 2 + off + jitter, persp: { near: 1, far: lerp(0.6, 0.08, b.k) }, sx: lerp(0.45, 1.4, b.k) }; } });
}
const projKey = el === 'bolt' ? 'thunderball' : 'fireball';
m.clip(projKey, 17200, { screen: { x: 0.5, y: 0.5 }, wh: 0.3, loop: true, hold: 900, tint: el === 'bolt' ? '#b48cff' : null, add: el === 'bolt', alpha: (u) => el === 'fire' ? 0.72 : 1, live: (tl2, S, g) => { if (!S._mouth) return null; const b = ballAt(tl2, S, g); return { x: b.x, y: b.y, wh: el === 'fire' ? lerp(0.34, 3.2, b.k) : lerp(0.26, 2.6, b.k), rot: el === 'fire' ? Math.atan2(b.y - S._mouth.y, b.x - S._mouth.x) + 0.3 * Math.sin(tl2 / 120) : 0 }; } });
m.hold(17250, 18100, (tl2, S) => { const u = seg(tl2, 0, 750); S.screen.push({ draw: (g) => { if (!S._mouth) return; const b = ballAt(tl2, S, g); D.zoomLines(g, b.x, b.y, tl2, 0.1 + 0.25 * u, el === 'bolt' ? '#dcecff' : '#ffd9a0'); } }); S.shake = Math.max(S.shake, 6 + 14 * u); });
m.flash(17200, 60, 300, flashC, 0.4);
// P08 it hits the lens; white; under the white the board is back with the camera high over the party, and the white clears onto them
m.beat(18000, 'it hits the lens'); if (el === 'bolt') m.clip('thunderball', 18000, { screen: { x: 0.52, y: 0.55 }, wh: 2.4, add: true, tint: '#b48cff' }); else m.clip('fireboom', 17950, { screen: { x: 0.52, y: 0.55 }, wh: 2.2, hold: 950, alpha: (u) => 1 - seg(u, 0.6, 1) });
m.flash(18000, 80, 300, flashC, 0.6);
m.hold(18080, 19800, (tl2, S) => { const k = E.outC(seg(tl2, 0, 200)); const out = 1 - E.sine(seg(tl2, 920, 1620)); S.white = Math.max(S.white, Math.min(k, out)); });
m.hold(18250, 1e9, (tl2, S) => { S.hideBoard = false; S.black = 0; S.panY = 0; S.cam = { cx: PC.x, cy: REST.cy - 200, zoom: 1.15 }; });
m.beat(19000, 'back down to the ground'); m.hold(19000, 19800, (tl2, S) => { const k = E.outC(seg(tl2, 0, 800)); S.panY = 0.28 * (1 - k); S.cam = { cx: PC.x, cy: REST.cy - 200, zoom: lerp(1.3, 1.15, k) }; });
m.beat(19800, 'silence');
m.hold(19000, 1e9, (tl2, S) => { S.dim = Math.max(S.dim, 0.5 * (1 - seg(tl2, 10900, 11600))); });
const t0 = 20300;
/* The targets take it: damage sprites from the first hit, a white flash on the body per wave, the camera closing on them; then, after
   the Divine Railstream, they turn black in the damage pose as the white comes up behind them, hold, and the light eats them. */
const SIL = { black: [1050, 1550], white: [1250, 1850], eat: [2400, 3000] };
function targetsHit(keys, waves, cam) {
  m.hold(t0, t0 + 7700, (tl2, S) => { for (const k of keys) { S.tok[k].hurt = true; const f = hurtArt(k, t0 + tl2); if (f) S.tok[k].img = f; } });
  m.cam(t0 + 120, 900, cam, E.outC);
  m.hold(t0 + 1100, t0 + 3100, (tl2, S) => { S.cam = Object.assign({}, S.cam, { zoom: cam.zoom * (1 + 0.06 * E.sine(seg(tl2, 0, 2000))) }); });
  // a decoded hurt frame keeps its own shape; the plain art (a target with no damage sprite) keeps the token's box
  const body = (g, k, S, own, img, a) => { const P = TOK[k], f = feet(P), M = S.tok[k], hw = own ? P.h * img.width / img.height : P.w; g.save(); g.translate(P.x + M.dx, f.y + M.dy); g.scale(P.flip, 1); g.globalAlpha = a; g.drawImage(img, -hw / 2, -P.h * P.foot, hw, P.h); g.restore(); };
  for (const at of waves) m.hold(t0 + at, t0 + at + 260, (tl2, S) => { const a = 0.75 * (1 - tl2 / 260); for (const k of keys) { const h = hurtArt(k, t0 + at + tl2), f = h || tl.art(k); if (f) S.world.push({ z: 6, draw: (g) => body(g, k, S, !!h, solidFrame(f, [255, 255, 255]), a) }); } });
  m.beat(t0 + SIL.black[0], 'silhouettes as the white rises'); m.beat(t0 + SIL.eat[0], 'the light takes them');
  m.hold(t0 + SIL.black[0], t0 + 3100, (tl0, S) => { const q = tl0 + SIL.black[0], b = E.sine(seg(q, SIL.black[0], SIL.black[1])), w = E.sine(seg(q, SIL.white[0], SIL.white[1])), e = E.sine(seg(q, SIL.eat[0], SIL.eat[1]));
    if (w > 0) S.world.push({ z: 70, draw: (g) => { g.fillStyle = 'rgba(240,234,248,' + w + ')'; g.fillRect(tl.SCENE.x - 4000, tl.SCENE.y - 4000, tl.SCENE.w + 8000, tl.SCENE.h + 8000); } });
    for (const k of keys) { const h = hurtArt(k, t0 + q), f = h || tl.art(k), P = TOK[k]; if (!f) continue; S.world.push({ z: 71, draw: (g) => { body(g, k, S, !!h, solidFrame(f, [0, 0, 0]), b * (1 - e));
      if (e > 0) { const r = P.h * (0.25 + 1.1 * e), gr = g.createRadialGradient(P.x, P.y, 0, P.x, P.y, r); gr.addColorStop(0, 'rgba(240,234,248,' + e + ')'); gr.addColorStop(1, 'rgba(240,234,248,0)'); g.fillStyle = gr; g.fillRect(P.x - r, P.y - r, r * 2, r * 2); } } }); } });
}
// the framing that holds every target, never closer than the mockup's
const frameOn = (keys, zMax) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const k of keys) { const P = TOK[k]; x0 = Math.min(x0, P.x - P.w / 2); x1 = Math.max(x1, P.x + P.w / 2); y0 = Math.min(y0, P.y - P.h / 2); y1 = Math.max(y1, P.y + P.h / 2); } return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, zoom: Math.max(1, Math.min(zMax, STAGE.h / ((y1 - y0) * 1.17), STAGE.w / ((x1 - x0) * 1.17 + 160))) }; };

/* ───────── the board impact ───────── */
if (el === 'bolt') {
  const V = '#c9a5ff';
  m.beat(t0, 'impact · damage gate');
  TG.forEach((k, n) => { const P = TOK[k]; const f = feet(P); m.skybolts(t0 + n * 60, 520, f.x, f.y, 4, '#bfe8ff'); m.clip('thunderall2', t0 + n * 80, { x: P.x, y: P.y - 20, w: 560, z: (q) => (q < 300 ? 50 : 4), add: true, tint: V }); m.shakeTok(t0, k, 900, 12); });
  [[-120, -80, -120, 1700], [120, 20, 0, 1900], [0, 100, 120, 1500]].forEach(([dx, dy, d, w]) => m.clip('thunder1', t0 + d, { x: PC.x + dx, y: PC.y + dy, w, z: 48, add: true, tint: V }));
  // second and third waves while the party is still reeling
  TG.forEach((k, n) => { const P = TOK[k]; const f = feet(P); m.skybolts(t0 + 480 + n * 70, 480, f.x, f.y, 3, '#bfe8ff'); m.clip('thunderball', t0 + 520 + n * 90, { x: P.x, y: P.y - 30, w: 620, z: 4, add: true, tint: V }); m.clip('thunder1', t0 + 900 + n * 110, { x: P.x + (n % 2 ? -80 : 80), y: f.y + 10, w: 1400, z: 3, add: true, tint: V }); m.shakeTok(t0 + 520, k, 900, 10); });
  m.clip('thunderall2', t0 + 950, { x: PC.x, y: PC.y - 40, w: 900, z: 4, add: true, tint: V }); m.shake(t0 + 500, 500, 26); m.shake(t0 + 950, 500, 30);
  targetsHit(TG, [300, 520, 950], frameOn(TG, 1.38));
} else {
  const vk = TG[0]; const Vt = TOK[vk]; const f = feet(Vt); const sgn = Math.sign(F.x - f.x) || -1;
  const near = SIDE.filter((k) => k !== vk);
  const other = near.length ? feet(TOK[near[0]]) : { x: f.x - 160 * sgn, y: f.y - 330 };
  // the fireball drops in from her side over 800 ms, from just above the frame, growing as it comes, a glow trail behind it and its light swelling on the ground under the victim
  const FB = 800, fbTop = (S) => tl.camView(S).top, fbAt = (u, S) => ({ x: lerp(f.x + 560 * sgn, f.x, u), y: lerp(fbTop(S) - 240, f.y - 70, u) });
  m.beat(t0 - FB, 'the fireball comes down');
  m.hold(t0 - FB, t0, (tl2, S) => { const u = Math.pow(seg(tl2, 0, FB), 1.5); S.world.push({ z: 3, draw: (g) => { const r = lerp(120, 520, u); const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, r); gr.addColorStop(0, 'rgba(255,150,60,' + (0.25 + 0.45 * u) + ')'); gr.addColorStop(1, 'rgba(255,90,20,0)'); g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.save(); g.translate(f.x, f.y); g.scale(1, 0.42); g.translate(-f.x, -f.y); g.fillRect(f.x - r, f.y - r, r * 2, r * 2); g.restore(); g.restore(); } });
    S.world.push({ z: 57, draw: (g) => { for (let i = 1; i <= 6; i++) { const q = Math.max(0, u - i * 0.045); const c = fbAt(q, S); D.fireball(g, c.x, c.y, lerp(80, 330, u) * (1 - i * 0.12), tl2 + i * 40, 0.35 * (1 - i / 7)); } } }); });
  m.clip('fireball', t0 - FB, { x: f.x, y: f.y, w: 600, z: 58, loop: true, hold: FB, alpha: (u) => u < 0.12 ? u / 0.12 : 1, live: (tl2, S) => { const u = Math.pow(seg(tl2, 0, FB), 1.5); const b = fbAt(u, S); const d = fbAt(Math.min(1, u + 0.01), S); return { x: b.x, y: b.y, w: lerp(340, 1300, u), rot: Math.atan2(d.y - b.y, d.x - b.x) }; } });
  m.hold(t0 - FB, t0, (tl2, S) => { S.shake = Math.max(S.shake, 10 * seg(tl2, 0, FB)); });
  m.beat(t0, 'impact · damage gate');
  // the collision: the ball bursts at 2400 px with two side bursts, an orange flash, a shock ring racing out along the ground
  m.clip('fireboom', t0, { x: Vt.x, y: Vt.y - 60, w: 2400, z: (q) => (q < 380 ? 60 : 4) }); m.clip('fireboom', t0 + 90, { x: Vt.x - 280, y: Vt.y + 40, w: 1300, z: (q) => (q < 290 ? 60 : 4) }); m.clip('fireboom', t0 + 160, { x: Vt.x + 320, y: Vt.y - 20, w: 1100, z: (q) => (q < 220 ? 60 : 4) });
  m.flash(t0, 50, 420, '#ffb060', 0.75);
  m.hold(t0, t0 + 700, (tl2, S) => { const u = seg(tl2, 0, 700); S.world.push({ z: 4, draw: (g) => { const R = lerp(80, 1500, E.outC(u)); g.save(); g.translate(f.x, f.y); g.scale(1, 0.42); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - u; g.lineWidth = lerp(90, 14, u); g.strokeStyle = '#ffd9a0'; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke(); g.lineWidth = lerp(40, 6, u); g.strokeStyle = '#ff8a30'; g.beginPath(); g.arc(0, 0, R * 1.08, 0, Math.PI * 2); g.stroke(); const gr = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.9); gr.addColorStop(0, 'rgba(255,200,120,' + (0.55 * (1 - u)) + ')'); gr.addColorStop(1, 'rgba(255,120,40,0)'); g.fillStyle = gr; g.fillRect(-R, -R, R * 2, R * 2); g.restore(); } }); });
  // the ground under them is thrown up: burning chunks arc out and fall; the scorch under the victim stays
  m.hold(t0, t0 + 1300, (tl2, S) => { const r = rng(29); S.world.push({ z: 61, draw: (g) => { const Tq = tl2 / 1000; for (let n = 0; n < 34; n++) { const an = -Math.PI * (0.15 + r() * 0.7), sp = 900 + r() * 1500, sz = 22 + r() * 48, rot0 = r() * 6, spin = (r() - 0.5) * 9; const x = f.x + Math.cos(an) * sp * Tq * 0.9, y = f.y - 40 + Math.sin(an) * sp * Tq + 1900 * Tq * Tq; if (y > f.y + 140) continue; g.save(); g.translate(x, y); g.rotate(rot0 + spin * Tq); g.fillStyle = '#141019'; g.beginPath(); g.moveTo(-sz * 0.5, -sz * 0.3); g.lineTo(sz * 0.1, -sz * 0.55); g.lineTo(sz * 0.55, -sz * 0.05); g.lineTo(sz * 0.3, sz * 0.5); g.lineTo(-sz * 0.35, sz * 0.4); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,140,50,' + (0.8 * (1 - seg(tl2, 300, 1200))) + ')'; g.beginPath(); g.moveTo(-sz * 0.5, -sz * 0.3); g.lineTo(sz * 0.1, -sz * 0.55); g.lineTo(sz * 0.55, -sz * 0.05); g.lineTo(sz * 0.15, -sz * 0.15); g.closePath(); g.fill(); g.restore(); } } }); });
  m.hold(t0, 1e9, (tl2, S) => { const a = 0.7 * E.outQ(seg(tl2, 0, 300)); S.world.push({ z: 2, draw: (g) => { g.save(); g.translate(f.x, f.y); g.scale(1, 0.42); const gr = g.createRadialGradient(0, 0, 0, 0, 0, 520); gr.addColorStop(0, 'rgba(10,6,8,' + a + ')'); gr.addColorStop(0.6, 'rgba(14,8,10,' + (a * 0.8) + ')'); gr.addColorStop(1, 'rgba(14,8,10,0)'); g.fillStyle = gr; g.fillRect(-520, -520, 1040, 1040); g.restore(); } }); });
  // fire everywhere: pillars in five places over a second, three fragments falling around the party, smoke, 140 embers
  m.clip('firepillar', t0 + 60, { x: f.x, y: f.y, w: 1100, z: 4 }); m.clip('firepillar', t0 + 380, { x: f.x - 330, y: f.y + 30, w: 900, z: 4 }); m.clip('firepillar', t0 + 520, { x: f.x + 300, y: f.y + 20, w: 950, z: 4 }); m.clip('firepillar', t0 + 700, { x: other.x + 40, y: other.y + 10, w: 800, z: 4 }); m.clip('firepillar', t0 + 950, { x: f.x + 80, y: f.y + 10, w: 1200, z: 4 });
  [[t0 + 220, f.x - 420, f.y + 60], [t0 + 360, f.x + 480, f.y - 40], [t0 + 500, other.x - 120, other.y + 40]].forEach(([at, x, y]) => { m.clip('comet', at, { x, y, w: 460, z: 54 }); m.flash(at + 650, 40, 260, '#ffd9a0', 0.3); m.shake(at + 650, 400, 16); });
  m.clip('smoke12', t0 + 300, { x: f.x, y: f.y + 40, w: 1400, z: 3 }); m.clip('smoke14', t0 + 500, { x: f.x, y: f.y, w: 1100, z: 3 }); m.clip('smoke14', t0 + 800, { x: f.x - 200, y: f.y + 20, w: 900, z: 3 });
  m.hold(t0, t0 + 1400, (tl2, S) => { const r = rng(13); S.world.push({ z: 62, draw: (g) => { g.save(); g.globalCompositeOperation = 'lighter'; for (let n = 0; n < 140; n++) { const an = r() * Math.PI * 2, sp = 300 + r() * 1300, k = tl2 / 1400; const x = f.x + Math.cos(an) * sp * E.outQ(k), y = f.y - 60 + Math.sin(an) * sp * 0.5 * E.outQ(k) + k * k * 320; g.globalAlpha = (1 - k) * (0.5 + r() * 0.5); g.fillStyle = r() < 0.5 ? '#ffd27a' : '#ff7a3d'; g.beginPath(); g.arc(x, y, 3 + r() * 7, 0, Math.PI * 2); g.fill(); } g.restore(); } }); });
  m.shakeTok(t0, vk, 900, 16); for (const k of near) m.shakeTok(t0, k, 900, 9);
  // the booms keep coming while they reel
  m.clip('fireboom', t0 + 600, { x: Vt.x + 60, y: Vt.y - 40, w: 1600, z: 4 }); m.clip('fireboom', t0 + 1000, { x: Vt.x - 120, y: Vt.y - 80, w: 1900, z: 4 }); m.shake(t0 + 380, 500, 26); m.shake(t0 + 600, 500, 30); m.shake(t0 + 1000, 600, 36); m.shakeTok(t0 + 600, vk, 800, 12); for (const k of near) m.shakeTok(t0 + 700, k, 700, 8);
  targetsHit([vk], [380, 600, 1000], { cx: Vt.x - 6, cy: Vt.y - 18, zoom: 1.9 });
}

const boltPath = D.boltPath;
/* ───────── the aftermath: the light takes them, the valley explosion, white, her return ───────── */
/* The valley, on painted art: quiet dark valley; a hair-thin bolt that breaks into dashes; one empty beat; the dome POPS in, black earth
   torn up round its foot; one inverted frame; the blast rips sideways; white; the near cliffs crumble on the white. Ms after M0. */
const VB={bolt:480,cut:800,gone:990,det:1090,neg:2150,burst:2220,white:2960,ero:[3250,4700]};
const VART={};
// violet to fire, pixel by pixel: same drawing, same brightness; magenta goes red, violet goes orange, pale lavender goes pale yellow
function fireify(src){const c=document.createElement('canvas');c.width=src.width;c.height=src.height;const x=c.getContext('2d');x.drawImage(src,0,0);const id=x.getImageData(0,0,c.width,c.height),d=id.data;
  for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);if(mx===mn)continue;const s=Math.min(1,(mx-mn)/mx*1.08),t=Math.min(1,r/Math.max(1,b)),h=lerp(36,6,t*t)/60;const lo=mx*(1-s);d[i]=mx;d[i+1]=lo+(mx-lo)*h;d[i+2]=lo;}
  x.putImageData(id,0,0);return c;}
function shade(src,color,a){const c=document.createElement('canvas');c.width=src.width;c.height=src.height;const x=c.getContext('2d');x.drawImage(src,0,0);x.globalCompositeOperation='source-atop';x.globalAlpha=a;x.fillStyle=color;x.fillRect(0,0,c.width,c.height);return c;}
function loadValleyArt(){
  const ok=i=>!!i&&(i.naturalWidth||i.width)>0,plate=IMG.vPlate,rocks=IMG.vRocks,debris=IMG.vDebris;if(!ok(plate)||!ok(rocks))return;
  const punch=i=>{const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.filter='brightness(1.45) contrast(1.5)';x.drawImage(i,0,0);return c;};
  const f=el==='bolt'?(i=>shade(i,'#000',0)):fireify,many=l=>l.filter(ok).map(f);
  const A={plate:f(punch(plate)),rocks:f(rocks),debris:ok(debris)?f(debris):null,dome:many([IMG.vDome1,IMG.vDome2]),burst:many([IMG.vBurst1,IMG.vBurst2])};if(!A.dome.length||!A.burst.length)return;
  A.rocksDark=shade(A.rocks,'#020104',.86);A.rocksLit=A.rocks;VART.black=shade(rocks,'#030108',1);VART[el]=A;}
// where the near cliffs sit in the frame (origin = frame centre, before the camera's slant and scale)
const rockBox=(W,H)=>{const w=W*1.14,h=w*941/1672;return{x:-w/2,y:H*.56-h,w,h};};
const rockXf=(c,W,H,P)=>{c.translate(W/2,H/2);c.rotate(P.rot);c.scale(P.sf,P.sf);const s=P.shake||0;if(s)c.translate(Math.sin(P.tl*.37)*H*.012*s,Math.cos(P.tl*.53)*H*.009*s);};
const drawRocks=(c,img,W,H)=>{const B=rockBox(W,H);c.drawImage(img,B.x,B.y,B.w,B.h);c.fillStyle='#030108';c.fillRect(-W,B.y+B.h-2,W*2,H);};
let RKD=null,RKC=null;
function rockGrain(W,H){if(RKD&&RKD.key===W+'x'+H)return RKD;const B=rockBox(W,H),mw=418,mh=235,c=document.createElement('canvas');c.width=mw;c.height=mh;const x=c.getContext('2d');x.drawImage(VART.black,0,0,mw,mh);const a=x.getImageData(0,0,mw,mh).data;
  const r=rng(97),bx=0,by=H*.1,sp=H*.0115,parts=[];let dmax=0;for(let y=B.y;y<H*.6;y+=sp)for(let q=-W*.56;q<W*.56;q+=sp){const px=q+(r()-.5)*sp,py=y+(r()-.5)*sp,u=Math.floor((px-B.x)/B.w*mw),v=Math.floor((py-B.y)/B.h*mh);if(u<0||u>=mw||v<0||(v<mh&&a[(v*mw+u)*4+3]<128))continue;const d=Math.hypot(px-bx,py-by)*(1+.1*(r()-.5));dmax=Math.max(dmax,d);parts.push({x:px,y:py,d,s:.6+r()*1.2,ph:r()*6.28,w:r()-.5});}
  const pits=[];for(let i=0;i<1700;i++){const an=r()*Math.PI*2,d=H*.1+r()*dmax;pits.push({x:bx+Math.cos(an)*d,y:by+Math.sin(an)*d,d,rad:H*(.003+r()*.005)});}
  return RKD={key:W+'x'+H,parts,pits,dmax,bx,by};}
// black cliffs on the white; ero 0..1 = they crumble from the blast outwards into fine grains that lift and drift
function crumblingRocks(g,P,a){const W=g.W,H=g.H,ero=P.ero;if(ero>=1||!VART.black)return;const q=(g.__base&&g.__base[0])||1,rw=Math.round(W*q),rh=Math.round(H*q);if(!RKC||RKC.width!==rw||RKC.height!==rh){RKC=document.createElement('canvas');RKC.width=rw;RKC.height=rh;}
  const c=RKC.getContext('2d');c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.clearRect(0,0,rw,rh);c.save();c.setTransform(q,0,0,q,0,0);rockXf(c,W,H,P);drawRocks(c,VART.black,W,H);
  if(ero>0){const D=rockGrain(W,H),R0=H*.08,R1=D.dmax*1.02,Rf=R0+(R1-R0)*ero;c.globalCompositeOperation='destination-out';c.fillStyle='#000';c.beginPath();c.arc(D.bx,D.by,Rf*.8,0,Math.PI*2);c.fill();
    const rr=rng(131);c.beginPath();for(let i=0;i<1500;i++){const q=rr(),an=rr()*Math.PI*2,rad=Rf*(.78+.42*q*q),br=H*(.002+.007*rr()),x=D.bx+Math.cos(an)*rad,y=D.by+Math.sin(an)*rad;c.moveTo(x+br,y);c.arc(x,y,br,0,Math.PI*2);}
    for(const p of D.pits){const o=seg(Rf,p.d*.7,p.d*.98);if(o<=0)continue;c.moveTo(p.x+p.rad*o,p.y);c.arc(p.x,p.y,p.rad*o,0,Math.PI*2);}c.fill();
    c.globalCompositeOperation='source-over';c.fillStyle='#0a0612';for(const p of D.parts){const tau=(ero-(p.d-R0)/(R1-R0))/.42;if(tau<=0||tau>=1)continue;const dx=p.x-D.bx,dy=p.y-D.by,dd=Math.hypot(dx,dy)||1,e=E.outQ(tau),s=H*.0042*p.s*(1-.5*tau);c.globalAlpha=1-tau*tau;c.fillRect(p.x+dx/dd*H*.1*e+Math.sin(tau*6+p.ph)*H*.012*tau+p.w*H*.05*tau,p.y+dy/dd*H*.03*e-H*.22*tau*(1+p.w*.4),s,s);}}
  c.restore();g.save();g.setTransform(q,0,0,q,0,0);g.globalAlpha=a;g.drawImage(RKC,0,0,W,H);g.restore();}
function valleyCam(tl){const a=E.outC(seg(tl,0,VB.det)),b=E.outC(seg(tl,VB.det,VB.neg)),c=E.outC(seg(tl,VB.burst,VB.burst+420));
  return{z:lerp(lerp(lerp(1.5,1.22,a),1.06,b),1,c)*(1+.07*(tl>VB.det?Math.exp(-(tl-VB.det)/110):0)),rot:lerp(lerp(lerp(-.17,-.115,a),-.08,b),-.045,c),ax:lerp(.46,.5,E.sine(seg(tl,0,VB.neg))),ay:lerp(lerp(.56,.69,E.sine(seg(tl,0,VB.det+300))),.6,c),sf:lerp(lerp(lerp(1.42,1.16,a),1.05,b),1,c)};}
function valleyShot(g,el,tl){const A=VART[el];if(!A)return;const W=g.W,H=g.H,V=valleyCam(tl),bolt=el==='bolt';
  const col=bolt?[178,112,255]:[255,128,40],rim=bolt?[255,60,230]:[255,50,16],pale=bolt?'#f1e7ff':'#fff1d6',css=(c,a)=>'rgba('+c[0]+','+c[1]+','+c[2]+','+a+')';
  const dt=tl-VB.det,bt=tl-VB.burst,on=dt>=0,burst=bt>=0;
  g.save();g.fillStyle='#050308';g.fillRect(-W*.1,-H*.1,W*1.2,H*1.2);g.translate(V.ax*W,V.ay*H);g.rotate(V.rot);g.scale(V.z,V.z);   // origin = the point of impact, on the ground
  const pw=W*1.5,ph=pw*941/1672,plate=()=>g.drawImage(A.plate,-pw*.5,-ph*.42,pw,ph);
  plate();
  // the ground and sky rush outward for a third of a second when it goes off, and again when it bursts
  const rush=Math.max(on?1-seg(dt,0,420):0,burst?1-seg(bt,0,520):0);if(rush>0)for(let i=1;i<=5;i++){g.save();g.globalAlpha=.34*rush;const s=1+.045*i*(.4+rush);g.scale(s,s);plate();g.restore();}
  // night before the blast; afterwards the plate goes dark again at the edges so the light carries the picture
  g.fillStyle='rgba(3,1,8,'+(on?.3+.25*seg(dt,0,700)+(burst?.25*seg(bt,40,260):0):.24)+')';g.fillRect(-W,-H*1.2,W*2,H*2.4);
  const glow=(x,y,r,sq,stops,mode,a)=>{g.save();g.globalCompositeOperation=mode;g.globalAlpha=a;g.translate(x,y);g.scale(1,sq);const gr=g.createRadialGradient(0,0,0,0,0,r);for(const[p,c]of stops)gr.addColorStop(p,c);g.fillStyle=gr;g.fillRect(-r,-r,r*2,r*2);g.restore();};
  // light falling on the painted ground and the ridges
  if(on){const fl=.9+.1*Math.sin(tl/23);glow(0,0,W*(.35+.5*E.outC(seg(dt,0,500))),.55,[[0,css(col,.95)],[.45,css(col,.5)],[1,'rgba(0,0,0,0)']],'color-dodge',.85*fl);
    const sky=E.sine(seg(dt,120,600));glow(-W*.2,-H*.42,W*.42,.34,[[0,css(rim,.5)],[1,css(rim,0)]],'screen',sky*(.5+.2*Math.sin(tl/170)));glow(W*.24,-H*.46,W*.46,.3,[[0,css(col,.6)],[1,css(col,0)]],'screen',sky*(.6+.2*Math.sin(tl/130+2)));
    // strikes along the ridges
    for(let i=0;i<7;i++){const at=180+i*260,u=(dt-at)/150;if(u<0||u>=1)continue;const r=rng(311+i*17+Math.floor(u*3)),x=(r()-.5)*W*.95;boltPath(g,x+(r()-.5)*W*.1,-H*.85,x,-H*(.26+.06*r()),r,W*.03,css(col,1),H*.0055,1-u*.5);}}
  const ring=(u,r0,r1,w,a)=>{if(u<=0||u>=1)return;const r=lerp(r0,r1,E.outC(u));g.save();g.globalCompositeOperation='lighter';g.scale(1,.2);g.globalAlpha=a*(1-u);g.strokeStyle=css(col,1);g.lineWidth=w*2.6*(1-u*.6);g.beginPath();g.arc(0,0,r*.985,0,Math.PI*2);g.stroke();g.strokeStyle=pale;g.lineWidth=w*(1-u*.7);g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.stroke();g.restore();};
  ring(seg(dt,0,620),W*.05,W*.95,H*.016,.85);ring(seg(dt,150,900),W*.05,W*.8,H*.008,.5);
  // the thin bolt: white for 60 ms, then a coloured hair, then it breaks into dashes and is gone
  const bl=tl-VB.bolt;if(bl>=0&&tl<VB.gone){const u=seg(bl,0,70),top=-H*1.1,w=H*(bl<70?.012:.0042),br=seg(tl,VB.cut,VB.gone);g.save();g.globalCompositeOperation='lighter';g.translate(0,0);g.transform(1,0,.06,1,0,0);
    const end=lerp(top,0,u),n=br>0?7:1,L=(end-top)/n;for(let i=0;i<n;i++){const a=top+L*i,keep=n===1?1:Math.max(0,1-br*(1.05+.35*((i*5)%3)/2)),m0=a+L/2,hl=L/2*keep;if(hl<=0)continue;for(const[k,c,al]of[[4,css(col,1),.28],[1.9,css(col,1),.85],[.8,'#fff',1]]){g.globalAlpha=al*(1-br*.35);g.fillStyle=bl<70?'#fff':c;g.fillRect(-w*k/2,m0-hl,w*k,hl*2);}}
    g.restore();glow(0,0,H*.11,.35,[[0,'#fff'],[.3,css(col,.9)],[1,css(col,0)]],'lighter',(.55+.3*Math.sin(tl/30))*(1-br));}
  if(on&&!burst){
    const s=lerp(.36,1,E.outC(seg(dt,0,330)))*(1+.09*seg(dt,330,1060)),R=W*.205*s,DH=R*1.04;
    // black earth torn up round the foot: back half, dome, front half
    const spikes=front=>{const r=rng(61),grow=E.outC(seg(dt,20,300));for(let i=0;i<190;i++){const an=(i+r()*.9)/190*Math.PI*2,ln=.1+.42*r()*r(),wd=.018+.026*r(),jit=r(),rr=1+.1*(r()-.5);const sn=Math.sin(an);if((sn>=0)!==front)continue;const cs=Math.cos(an),b=R*1.04*rr,x=cs*b*.985,y=sn*b*.1,l=R*ln*grow*(.9+.1*Math.sin(tl/50+jit*9)),ox=cs*l,oy=front?sn*l*(.3+.2*jit)-l*.1*(1-sn):-l*(.3+.35*jit),px=-sn*R*wd,py=cs*R*wd*.22;g.fillStyle=i%5?'#07040c':'#1a1024';g.beginPath();g.moveTo(x-px,y-py);g.lineTo(x+ox,y+oy);g.lineTo(x+px,y+py);g.closePath();g.fill();}};
    g.save();g.scale(1,.14);const bk=g.createRadialGradient(0,0,R*.8,0,0,R*1.34);bk.addColorStop(0,'rgba(5,2,10,.95)');bk.addColorStop(.6,'rgba(5,2,10,.8)');bk.addColorStop(1,'rgba(5,2,10,0)');g.fillStyle=bk;g.fillRect(-R*1.4,-R*1.4,R*2.8,R*2.8);g.restore();
    spikes(false);
    glow(0,-DH*.35,R*1.9,.85,[[0,css(col,.85)],[.5,css(rim,.3)],[1,css(rim,0)]],'screen',.8);
    // the drawn dome: two frames each way round, on 12s; it overshoots, then swells until it can't hold
    const fi=Math.floor(dt/84),F=A.dome[fi%A.dome.length],mir=(fi>>1)%2?-1:1,iw=R*2/.79,ih=iw*941/1672,wob=1+.012*Math.sin(tl/21);
    g.save();g.beginPath();g.moveTo(-R*.985,0);g.ellipse(0,0,R*.985,DH,0,Math.PI,0);g.ellipse(0,0,R*.985,R*.07,0,0,Math.PI);g.fillStyle=bolt?'#1a0638':'#380a04';g.globalAlpha=.82;g.fill();g.restore();
    g.save();g.globalCompositeOperation='screen';g.scale(mir*wob,2-wob);g.drawImage(F,-iw*.495,-ih*.835,iw,ih);g.globalAlpha=.3+.25*Math.sin(tl/37);g.scale(1.035,1.045);g.drawImage(F,-iw*.495,-ih*.835,iw,ih);g.restore();
    // streaks racing round it, and a white heart that grows
    g.save();g.globalCompositeOperation='lighter';g.lineCap='round';const r2=rng(19);for(let i=0;i<9;i++){const h=.1+.75*r2(),sp=(2.4+2.2*r2())/1000,a0=r2()*7+tl*sp,rx=R*.97*Math.sqrt(1-h*h),y=-DH*h;for(let j=0;j<7;j++){const a=a0+j*.14;if(Math.sin(a)<-.15)continue;g.globalAlpha=.75*(j+1)/7;g.strokeStyle=j>3?'#fff':css(col,1);g.lineWidth=H*.0065*(j+1)/7;g.beginPath();g.ellipse(0,y,rx,rx*.16,0,a,a+.16);g.stroke();}}g.restore();
    const ht=E.inQ(seg(dt,300,1060));glow(0,-DH*.18,R*(.5+.75*ht),.62,[[0,'rgba(255,255,255,1)'],[.45,'rgba(255,255,255,.8)'],[1,css(col,0)]],'screen',.55+.45*ht);
    // the air it pushes out
    for(const[at,ms,k]of[[40,420,.6],[240,560,.42],[620,440,.3]]){const u=(dt-at)/ms;if(u<=0||u>=1)continue;const q=1+k*E.outC(u);g.save();g.globalCompositeOperation='screen';g.globalAlpha=.7*(1-u);g.beginPath();g.rect(-R*q,-DH*q,R*q*2,DH*q);g.clip();g.scale(R*q,DH*q);const sk=g.createRadialGradient(0,0,0,0,0,1);sk.addColorStop(0,css(col,0));sk.addColorStop(.8,css(col,0));sk.addColorStop(.93,css(col,.35));sk.addColorStop(.985,'rgba(255,255,255,.55)');sk.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=sk;g.fillRect(-1,-1,2,1);g.restore();}
    spikes(true);
    // small rock shaken loose, rising against the light
    if(A.debris){const r=rng(53);for(let i=0;i<46;i++){const an=r()*Math.PI*2,lag=r()*500,sp=.3+r(),sz=H*(.008+.022*r()*r()),k=r(),ci=Math.floor(r()*8),d=dt-lag;if(d<=0)continue;const u=d/1060,x=Math.cos(an)*R*(1+.3*sp*E.outQ(u)),y=Math.sin(an)*R*.2-H*.3*sp*E.outQ(u);g.save();g.translate(x,y);g.rotate(k*6+(k-.5)*u*7);g.drawImage(A.debris,(ci%4)*418,(ci>>2)*470,418,470,-sz,-sz*1.12,sz*2,sz*2.25);g.restore();}}
  }
  if(burst){const k=E.outC(seg(bt,0,200)),slow=seg(bt,0,760),fi=Math.floor(bt/95),F=A.burst[Math.min(1,fi)?(fi%A.burst.length):0],mir=(fi>>1)%2?-1:1,iw=W*lerp(.6,1.16,k)*(1+.14*slow),ih=iw*941/1672*lerp(.6,1,k)*(1+.12*slow);
    glow(0,H*.02,W*.75,.36,[[0,css(col,1)],[.5,css(col,.55)],[1,css(col,0)]],'screen',1);
    g.save();g.globalCompositeOperation='screen';g.scale(mir,1);g.drawImage(F,-iw*.5,-ih*.635,iw,ih);g.globalAlpha=.5;g.scale(-1.25,1.06);g.drawImage(A.burst[(fi+1)%A.burst.length],-iw*.5,-ih*.635,iw,ih);g.restore();
    glow(0,0,W*(.2+.08*k+.75*E.inC(slow)),.2+.6*E.inC(slow),[[0,'#fff'],[.55,'rgba(255,255,255,.95)'],[1,'rgba(255,255,255,0)']],'screen',1);
    // rock blown past us: most of it flies out flat, some of it comes at the camera
    if(A.debris){const r=rng(77);for(let i=0;i<58;i++){const an=-Math.PI*(r()*1.16-.08),sp=.35+r()*.95,near=r()<.22,ci=Math.floor(r()*8),k0=r(),lag=r()*160,d=bt-lag;if(d<=0)continue;const u=E.outQ(Math.min(1,d/820)),D0=W*(.06+.66*u)*sp,x=Math.cos(an)*D0,y=Math.sin(an)*D0*.5-H*.04+H*.3*u*u*(near?.8:.25),sz=H*(near?.03+.1*u*k0:.008+.022*k0);g.save();g.translate(x,y);g.rotate(k0*6+(k0-.5)*u*9);g.drawImage(A.debris,(ci%4)*418,(ci>>2)*470,418,470,-sz,-sz*1.12,sz*2,sz*2.25);g.restore();}}}
  g.restore();
  // the near cliffs: night shapes, then lit by the blast, then thrown into black against it
  const sh=on?Math.max(.9*Math.exp(-dt/260),.3,burst?1.1:0):0;g.save();rockXf(g,W,H,{rot:V.rot*1.15,sf:V.sf,shake:sh,tl});drawRocks(g,A.rocksDark,W,H);const lit=on?(burst?lerp(1,.25,seg(bt,60,420)):.45+.55*Math.exp(-dt/240)):0;if(lit>0){g.globalAlpha=lit;drawRocks(g,A.rocksLit,W,H);}g.restore();
  const v=g.createRadialGradient(W/2,H*.55,H*.45,W/2,H*.55,W*.62);v.addColorStop(0,'rgba(0,0,0,0)');v.addColorStop(1,'rgba(2,0,6,'+(burst?.3*(1-seg(bt,200,600)):on?.5:.5)+')');g.fillStyle=v;g.fillRect(-W*.1,-H*.1,W*1.2,H*1.2);
  // detonation pop: two bright frames. Then, at the end, one inverted frame
  if(on&&dt<70){g.fillStyle='rgba(255,255,255,'+(.85*(1-dt/70))+')';g.fillRect(-W*.1,-H*.1,W*1.2,H*1.2);}
  if(tl>=VB.neg&&tl<VB.burst){g.save();g.globalCompositeOperation='difference';g.fillStyle='#fff';g.fillRect(-W*.1,-H*.1,W*1.2,H*1.2);g.restore();}
  if(burst&&bt<160){g.fillStyle='rgba(255,255,255,'+(.9*(1-bt/160))+')';g.fillRect(-W*.1,-H*.1,W*1.2,H*1.2);}
}
// the pictures and the blend modes run once under the lens whiteout (18.4 s), so the dome does not stall a frame on its first use
function warmValley(g,el){const A=VART[el];if(!A)return;for(const i of [A.plate,A.rocksDark,A.rocksLit,A.debris,...A.dome,...A.burst,VART.black])if(i)g.drawImage(i,0,0,4,4);rockGrain(g.W,g.H);for(const q of [700,1200,1300,2500])valleyShot(g,el,q);}
function valleyBlast(T,m,el,M0){
  m.hold(M0-5000,M0-4930,(tl,S)=>{S.screen.push({draw:g=>warmValley(g,el)});});
  m.beat(M0,'the valley · night, nothing moves');m.beat(M0+VB.bolt,'a hair-thin bolt');m.beat(M0+VB.gone,'it is gone · one empty beat');m.beat(M0+VB.det,'the dome · the earth is torn up round it');m.beat(M0+VB.neg,'one inverted frame');m.beat(M0+VB.burst,'it bursts sideways');m.beat(M0+VB.white,'white · the near cliffs crumble');
  m.hold(M0,M0+3450,(tl,S)=>{S.hideBoard=true;S.screen.push({draw:g=>valleyShot(g,el,tl)});});
  m.shake(M0+VB.bolt,160,5);m.shake(M0+VB.det,700,34);m.hold(M0+VB.det,M0+VB.neg,(tl,S)=>{S.shake=Math.max(S.shake,5+9*seg(tl,500,1060));});m.shake(M0+VB.burst,760,52);
  m.hold(M0+VB.white,M0+5150,(tl0,S)=>{const tl=tl0+VB.white,V=valleyCam(tl);S.over.push({draw:g=>crumblingRocks(g,{rot:V.rot*1.15,sf:V.sf*(1-.03*seg(tl,VB.white,5100)),shake:.7*(1-seg(tl,VB.white,VB.white+700)),tl,ero:seg(tl,...VB.ero)},seg(tl0,0,130))});});
}
loadValleyArt();
// the impact whiteout snaps off onto the valley
m.hold(t0 + 2850, t0 + 3500, (tl2, S) => { S.white = Math.max(S.white, E.sine(seg(tl2, 0, 150)) * (1 - E.sine(seg(tl2, 250, 650)))); });
m.shake(t0, 1400, 44);
const M0 = t0 + 3100;
valleyBlast(T, m, el, M0);
// white takes the frame and holds while the cliffs crumble; the board is back under it as it clears
m.hold(M0 + VB.white, M0 + 5600, (tl2, S) => { S.white = Math.max(S.white, E.sine(seg(tl2, 0, 170)) * (1 - E.sine(seg(tl2, 1940, 2640)))); });
m.hold(M0 + 4900, 1e9, (tl2, S) => { S.hideBoard = false; S.black = 0; S.cam = { cx: REST.cx, cy: REST.cy, zoom: 1 }; });
m.beat(M0 + 4900, 'back to the fight'); m.descend(M0 + 4800, 'faf');
m.hold(M0 + 4800, M0 + 6500, (tl2, S) => { S.tok.faf.pose = 'air'; }); m.hold(M0 + 6500, M0 + 6800, (tl2, S) => { S.tok.faf.pose = 'crouch'; S.tok.faf.sy = 1 - 0.04 * Math.sin(Math.PI * tl2 / 300); }); m.shake(M0 + 6500, 800, 26); m.dust(M0 + 6500, F.x, ff.y + 10, 1100, 'land');
m.beat(M0 + 7200, 'undim');
const TOTAL = cfg.totalMs || (M0 + 8000);

// the pictures prepared above reach the graphics card before the first frame, so the opening slide does not stall
{ const w = document.createElement('canvas'); w.width = w.height = 8; const x = w.getContext('2d'); const PA = VART[el]; for (const i of [PORTRAIT, PORTRAIT && exitEdge(PORTRAIT, 0.45), VART.black].concat(PA ? [PA.plate, PA.rocksDark, PA.rocksLit, PA.debris].concat(PA.dome, PA.burst) : [])) if (i) x.drawImage(i, 0, 0, 8, 8); try { x.getImageData(0, 0, 1, 1); } catch (e) {} for (let i = 0; i < 3; i++) await new Promise((ok) => setTimeout(ok, 30)); }

// readyHook: the outer emits oni:animationStart only when the tracks actually
// begin, so the director's offset gate (20.3 s) lands on the board impact and
// not a pre-roll earlier.
await tl.run(T, { total: TOTAL, sfx: cfg.sfx || [], onStart: () => { const h = ctx.params.readyHook; if (h) { try { Hooks.callAll(h); } catch (e) {} } } });
oni.fireDone();
