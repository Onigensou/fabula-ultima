// ═════════ Dragon's Gate (Fafnir Castle elite) — family head (move-engine). Round 1, 2026-12-10.
// The Gate is ONE token with two looks: its face (the dragon bursting out of the wall) seen from the Front, its back plating
// (wall + tail) seen from Behind. Each client sees one side (dragons-gate-view.js); while an action plays every client slides
// to the side it lands on. So each move is staged on ONE side: Front moves on the face look, Behind moves on the back look.
// Page: the two looks are two actors (ACT.gateF / ACT.gateB, the shipped idle videos at their measured spots), one shown.
// Game: both are the Gate token; the look on screen is drawn by dragons-gate-stage.js (port note on the page).
// Stage-local reference px (1682 x 788 stage of the 4000 x 1333 hall). Front = LEFT in this fight (FRONT_DIR -1).
const GROUPS = { face: "Face · moves in Front", back: "Back · moves Behind", both: "Either side", over: "Overdrive" };
const IN_GAME = typeof TARGETS !== "undefined";
// the game: the Gate's stage (dragons-gate-stage.js) draws the look; the move steers it through ANIM (see dgSync below)
const DGS = IN_GAME ? globalThis.__ONI_DG_STAGE__ || null : null;
// Front = the side the face looks to (page: left). Every x on the page is drawn for Front = left; MIR() mirrors it in the game.
let FRONT_DIR = -1;
if (DGS) FRONT_DIR = DGS.LOOK.front === "right" ? 1 : -1;
const MIR = () => -FRONT_DIR;
// the camera on each side (dragons-gate-view VIEW.screenWall: the wall at x 1262 / 490 of a 1682 screen)
const DG_VIEW = { front: { x: 9, y: 394 }, behind: { x: 781, y: 394 } };
// tex / heatRgb / forceFront: what the game's stage is told (page: unused). Recorded in the game, so a beat's writes replay.
const DG = (IN_GAME ? meRec : (o) => o)({ view: "front", glow: 0, heatRgb: null, tex: null, forceFront: null });
// the game: the Gate is ONE token the stage dresses. The moves lean / slide / squash a stand-in per look (never the token
// itself: the timeline would paint a flat copy of the token's own art); dgSync hands the stand-ins to the stage each frame.
function dgStandIn(id, key) { const G = DGS && DGS.lookGeom(key), f = G ? toM(G.drawn) : { x: OX(CASTER), y: OY(CASTER) };
  const st = meRec({ opacity: "", zIndex: 0, filter: "", transform: "" }), ms = meRec({ filter: "", transform: "", transformOrigin: "" });
  const raw = Object.assign({}, meRaw(CASTER), { id, key: "dg_" + id, x: f.x, y: f.y, cx: f.x, cy: f.y - 600, dx: 0, dy: 0, rot: 0, kx: 1, ky: 1, lift: 0, bob: 0, s: 1, hb: 1250, wb: 800, pxK: 1.9,
    geo: G, el: { style: st }, body: { style: ms }, media: { style: ms, tagName: "IMG", getAttribute: () => null, play: () => Promise.resolve(), pause() {} } });
  const a = meRec(raw); ME_ACTORS.push(a); return a; }
const GSF = IN_GAME ? dgStandIn("gateF", "face") : null, GSB = IN_GAME ? dgStandIn("gateB", "back") : null;
if (IN_GAME) { const G = DGS && DGS.lookGeom("face"); DG.view = G && G.view === "behind" ? "behind" : "front"; }   // this client's side (a Turn plays from it)
const gateF = () => (IN_GAME ? GSF : ACT.gateF);
const gateB = () => (IN_GAME ? GSB : ACT.gateB);
const gateOn = () => (DG.view === "front" ? gateF() : gateB());
// points on a look, as offsets (in drawn px) from the look's wall foot. Measured on the in-game 1080p proof (r5).
// face: the maw (r2: re-measured on the jaw opening), the lower claw tips, the breach; back: the tail tip, the hole the tail comes out of, the top edge.
const DG_PT = { maw: [-556, -392], claw: [-410, -70], breach: [-120, -300], top: [-60, -1250], tail: [500, -195], hole: [60, -520], btop: [40, -1250] };
const FOOT = { gateF: { x: 532.1, y: 661.3 }, gateB: { x: 243.9, y: 647.2 }, gateBT: { x: 836.4, y: 622.8 }, gateFT: { x: 591.0, y: 679.3 } };
if (IN_GAME) { FOOT.gateF = { x: GSF.x, y: GSF.y }; FOOT.gateB = { x: GSB.x, y: GSB.y }; }
// the point follows the look's lean too (rotate about the actor's bottom-centre pivot, as setPos does)
function gpt(g, k) { const o = DG_PT[k], f = FOOT[g.id] || { x: OX(g), y: OY(g) }; const x = f.x + g.dx + o[0] * MIR(), y = f.y + g.dy + o[1] - (g.lift || 0);
  const r = (g.rot || 0) * MIR() * Math.PI / 180; if (!r) return { x, y }; const px = OX(g), py = OY(g) - (g.lift || 0), ux = x - px, uy = y - py;
  return { x: px + ux * Math.cos(r) - uy * Math.sin(r), y: py + ux * Math.sin(r) + uy * Math.cos(r) }; }
// the point as it will be at lean deg (aim ahead of a lean that is still running)
function gptAt(g, k, deg) { const r0 = g.rot; g.rot = deg; const p = gpt(g, k); g.rot = r0; return p; }
const SMOG_GLOW = "205,225,100", SMOG = "165,185,70", STONE_GLOW = "205,185,140", GRIT = "190,172,138", RED_HOT = "255,86,40", EMBER = "255,150,60", STONE = "150,120,110", DUSTC = "170,150,135", IRON = "190,196,210";
// targets: Front heroes / Behind heroes on the page (the game: the action's targets)
const frontHeroes = () => (IN_GAME ? TARGETS : PARTY.filter((p) => p.side === "front"));
const behindHeroes = () => (IN_GAME ? TARGETS : PARTY.filter((p) => p.side === "behind"));
// the page's results (the game passes BD's real result per target)
const landed = (t, p = 1) => { if (IN_GAME) { const m = moveResult(t); if (m) return m.hit; } return p >= 1 || MOVE_RNG() < p; };

// ───────── pieces
// a pixelfx clip with flip / rotation (shared pxfx() has neither). len = drawn length from the anchor along the clip's +x.
// steer (game): { a, gr, op } read every frame: a = rotation (deg), gr = size factor, op = opacity factor (the page steers its CSS)
function gfx(key, pt, { h = 0, len = 0, flip = false, rot = 0, rate = 1, loop = false, sy = 1, z = 3990, steer = null } = {}) {
  const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const k = len ? len / ((1 - c.ax) * c.w * .55) : h / (c.h * .55);
  const o = { scale: k, rate, flip, rot, loop, sy };
  const L = []; if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }));
  // the page's z 300 = under the party (heroes stand at z = their y): the game's under layer
  L.push(clip("px_" + key + "_front", pt, IN_GAME && z < 335 ? { ...o, parent: $("fground") } : { ...o, z }));
  if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", pt, { ...o, z: z + 1, blend: "plus-lighter" }));
  const G = IN_GAME && steer ? L.map((l) => l.game).filter(Boolean) : [];
  const wrapA = () => { for (const q of G) { const a0 = q.alpha; q.alpha = (u) => (a0 ? a0(u) : 1) * Math.max(0, Math.min(1, steer.op == null ? 1 : steer.op)); } };
  for (const q of G) { const w0 = q.w; q.live = () => ({ x: q.x, y: q.y, w: w0 * (steer.gr == null ? 1 : steer.gr), rot: (steer.a == null ? rot : steer.a) * Math.PI / 180 }); }
  wrapA();
  return { els: L.map((l) => l.el).filter(Boolean), stop: (ms = 300) => { const r = Promise.all(L.map((l) => l.stop(ms))); wrapA(); return r; } };
}
// the cracks in the wall heat up: a red-orange rim + brightness on the look (game: a filter on the look's mesh)
function heat(g, to, ms = 500, rgb = RED_HOT) { const a0 = DG.glow; return tween(ms, EASE.sine, (t) => { DG.glow = lerp(a0, to, t); applyHeat(g, rgb); }); }
function applyHeat(g, rgb = RED_HOT) { if (IN_GAME) { DG.heatRgb = rgb; return; } if (!g || !g.media) return; const v = DG.glow;
  g.media.style.filter = v <= .01 ? "" : `drop-shadow(0 0 ${Math.round(18 * v)}px rgba(${rgb},${.9 * v})) brightness(${1 + .22 * v}) saturate(${1 + .3 * v})`; }
// grit and pebbles sifting off the top of the wall
function sift(g, n = 18, { k = "top", spread = 260, rgb = DUSTC } = {}) { const p = gpt(g, k);
  for (let i = 0; i < n; i++) addP("field", { x: p.x + rnd(-spread, spread), y: p.y + rnd(0, 120), vx: rnd(-.01, .01), vy: rnd(.15, .35), g: .0012, life: rnd(900, 1700), r: rnd(1.5, 4),
    draw: (c, q, u) => { c.fillStyle = `rgba(${rgb},${1 - u})`; c.fillRect(q.x, q.y, q.r, q.r); } }); }
// a dust roll along the floor at a point (both ways)
function floorDust(pt, { n = 16, s = 1, rgb = DUSTC, dir = 0 } = {}) { for (let i = 0; i < n; i++) { const sx = dir || (i % 2 ? 1 : -1);
  addP("field", { x: pt.x + rnd(-20, 20) * s, y: pt.y + rnd(-6, 6) * s, vx: sx * rnd(.08, .32) * s, vy: rnd(-.05, -.01), drag: .985, life: rnd(700, 1400), r: rnd(10, 26) * s,
    draw: (c, q, u) => glow(c, q.x, q.y, q.r * (1 + u), rgb, .32 * (1 - u)) }); } }
// a hurled lump of rubble (a few stones), from p to q on an arc
function rubble(p, q, { ms = 520, arc = 140, n = 4, s = 1 } = {}) { const stones = Array.from({ length: n }, (_, i) => ({ ox: rnd(-16, 16) * s, oy: rnd(-12, 12) * s, r: (i ? rnd(7, 12) : rnd(16, 22)) * s, sp: rnd(-.02, .02), pts: Array.from({ length: 6 }, () => rnd(.7, 1.15)) }));
  return fly(p, q, { ms, arc, ease: EASE.lin, layer: "hit", trail: (c, x, y) => { if (Math.random() < .7) addP("field", { x: x + rnd(-8, 8) * s, y: y + rnd(-8, 8) * s, life: 500, r: rnd(6, 14) * s, draw: (c2, o, u) => glow(c2, o.x, o.y, o.r * (1 + u), DUSTC, .35 * (1 - u)) }); },
    draw: (c, pp) => { for (const s of stones) { c.save(); c.translate(s.ox, s.oy); c.rotate((pp.t || 0) * 0 + s.sp * performance.now()); c.beginPath();
      s.pts.forEach((k, i) => { const an = i / 6 * Math.PI * 2; c[i ? "lineTo" : "moveTo"](Math.cos(an) * s.r * k, Math.sin(an) * s.r * k); }); c.closePath();
      c.fillStyle = "rgb(92,72,66)"; c.fill(); c.strokeStyle = "rgb(40,28,30)"; c.lineWidth = 2 * Math.sqrt(s); c.stroke(); c.fillStyle = "rgba(190,160,140,.55)"; c.fillRect(-s.r * .4, -s.r * .5, s.r * .5, s.r * .3); c.restore(); } } }); }
// an iron chain drawn from p to the point fn() returns (links along the line); returns { stop }
function chain(p, toFn, { ms = 260, life = 1600 } = {}) { const o = { on: true }; addP("hit", { x: p.x, y: p.y, life, draw: (c, q, u) => { if (!o.on) return; const k = Math.min(1, u * life / ms), e = toFn(), ex = lerp(q.x, e.x, k), ey = lerp(q.y, e.y, k) + Math.sin(k * Math.PI) * 30;
  const L = Math.hypot(ex - q.x, ey - q.y), n = Math.max(2, Math.floor(L / 24)), an = Math.atan2(ey - q.y, ex - q.x);
  for (let i = 0; i < n; i++) { const t = i / n, x = lerp(q.x, ex, t), y = lerp(q.y, ey, t) - Math.sin(t * Math.PI) * 18 * (1 - k * .7);
    c.save(); c.translate(x, y); c.rotate(an + (i % 2 ? Math.PI / 2 : 0) * 0); c.strokeStyle = "rgb(60,58,66)"; c.lineWidth = 9; c.beginPath(); c.ellipse(0, 0, 15, i % 2 ? 4 : 9, 0, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgb(${IRON})`; c.lineWidth = 4; c.stroke(); c.restore(); } } });
  // In the game the move is recorded in a dry run and played back afterwards: a flag flipped at the end of the run
  // would already be off when playback draws (the Grasp chain never showed, 12-10). There the chain lives exactly
  // its `life` (callers pass the moment they stop it); stop() only acts on the live page.
  return { stop: () => { if (!IN_GAME) o.on = false; } }; }
// fangs closing on a point (two white crescents snap together)
function fangSnap(pt, s = 1) { for (const sgn of [-1, 1]) addP("hit", { x: pt.x, y: pt.y, life: 260, draw: (c, q, u) => { const k = EASE.outCubic(Math.min(1, u * 1.6)), y = q.y + sgn * lerp(70, 6, k) * s;
  c.fillStyle = `rgba(255,255,255,${u < .7 ? 1 : (1 - u) / .3})`; for (let i = -2; i <= 2; i++) { const x = q.x + i * 22 * s; c.beginPath(); c.moveTo(x - 9 * s, y); c.lineTo(x + 9 * s, y); c.lineTo(x, y - sgn * 30 * s); c.closePath(); c.fill(); } } }); }
// page stand-in for Battle Director's own status display (the game script draws no text)
function statusTag(t, text, rgb) { if (FAST || IN_GAME) return; const p = FCAM.screen(head(t)); const n = document.createElement("div");
  Object.assign(n.style, { position: "absolute", left: p.x + "px", top: (p.y - 6) + "px", transform: "translate(-50%,-100%)", font: "700 15px Signika, sans-serif", color: `rgb(${rgb})`,
    letterSpacing: ".06em", textShadow: "0 2px 0 #000, 0 0 6px #000", whiteSpace: "nowrap", zIndex: 61, opacity: 0 });
  DNL.appendChild(n); n.textContent = text;
  tween(1500, EASE.lin, (u) => { n.style.opacity = u < .15 ? u / .15 : u > .75 ? (1 - u) / .25 : 1; n.style.top = (p.y - 6 - 18 * u) + "px"; }).catch(() => {}).then(() => n.remove()); }
function missFx(t) { sfx("miss", .5); statusTag(t, "Miss", "220,220,220"); const d = t.flip < 0 ? -1 : 1; slide(t, d * 22, 160).then(() => slide(t, 0, 300, 0)).catch(() => {}); }
// one hit on a hero: clip + number + flinch (or a miss)
function hitHero(t, dmg, el, { key = "001_hit_physical", scale = 1, at = null, p = 1, tier = "normal", flip = false } = {}) {
  if (!landed(t, p)) { missFx(t); return false; }
  clip(key, at || center(t), { scale: t.s * scale, flip, z: 4000 }); dmgNum(t.id, numAt(t), dmg, { element: el }); hitReact(t, tier); return true; }
// the camera on a side (page: the side view; the game: dragons-gate-view already put it there)
const viewAt = (v) => DG_VIEW[v];
async function camNudge(dx, dz, ms, ease = EASE.sine) { if (IN_GAME) return; const v = viewAt(DG.view); await FCAM.to({ x: v.x + dx, y: v.y, z: dz }, ms, ease); }

// a burst of the cel-shaded dust clip (pixelfx fu/cel-dust) along the Gate's base; dir = the way it rolls (+1 right)
function celDust(g, dir, { n = 1, s = 1.2, span = [-560, 140] } = {}) { if (FAST) return; const f = FOOT[g.id] || { x: OX(g), y: OY(g) };
  for (let i = 0; i < n; i++) clip("px_dg_celdust_front", { x: f.x + g.dx + rnd(span[0], span[1]) * MIR(), y: f.y + g.dy + rnd(-6, 10) }, { scale: s * rnd(.8, 1.15), flip: dir < 0, z: 3990 }); }
// a steady stream of it while the Gate moves; returns { stop }
function dustStream(g, dir, perSec, o = {}) { const st = { on: perSec > 0 }; (async () => { while (st.on && !FAST) { celDust(g, dir, o); await wait(1000 / perSec); } })(); return { stop: () => { st.on = false; } }; }
// a flattened hero peels up off the floor: stretch up, overshoot, wobble, settle, little shake
async function peelUp(t) { t.flat = false;
  await squash(t, .8, 1.3, 140, EASE.out); await squash(t, 1.14, .86, 110, EASE.sine); await squash(t, .95, 1.06, 100, EASE.sine); await squash(t, 1, 1, 160, EASE.outBack);
  const x0 = t.dx; for (const d of [5, -4, 3, 0]) await slide(t, x0 + d, 45, t.dy); if (t.el) t.el.style.zIndex = Math.round(t.y); }

// ───────── Petrify (page look; the game shows its own status). The hero greys into stone a beat after the hit (after the
// flinch, which restores the filter it found), a crack climbs it and chips fall.
const STONE_FILTER = "grayscale(1) sepia(.3) brightness(.82) contrast(1.15)";
function petrify(t, delay = 520, { quiet = false } = {}) { if (IN_GAME || !t || !t.media) return; t.stone = true;
  if (quiet) { t.media.style.filter = STONE_FILTER; return; }
  wait(delay).then(() => { if (!t.stone) return; sfx("crack", .4);
    tween(380, EASE.out, (u) => { t.media.style.filter = `grayscale(${u}) sepia(${.3 * u}) brightness(${1 - .18 * u}) contrast(${1 + .15 * u})`; }).catch(() => {});
    const h = hgt(t), x0 = OX(t), y0 = OY(t), pts = [[0, 0]]; for (let i = 1; i <= 7; i++) pts.push([rnd(-.16, .16) * wid(t), -i / 7 * h * .95]);
    addP("hit", { x: x0, y: y0, life: 900, draw: (c, q, u) => { const k = Math.min(1, u * 2.4); c.strokeStyle = `rgba(60,52,46,${u < .7 ? .9 : (1 - u) / .3 * .9})`; c.lineWidth = 2.5; c.beginPath();
      const n = Math.max(1, Math.round(k * 7)); for (let i = 0; i <= n; i++) c[i ? "lineTo" : "moveTo"](q.x + pts[i][0], q.y + pts[i][1]); c.stroke(); } });
    shards("hit", center(t), STONE, 8, .45); statusTag(t, "Petrify", "205,195,175"); }); }
// the stone breaks off (Gate Crash on a Petrified hero): chips burst, the hero is flesh again
function shatter(t) { if (IN_GAME || !t) return; t.stone = false; sfx("crack", .6); shards("hit", center(t), "170,160,150", 26, 1.1); shards("hit", head(t), "120,112,104", 12, .8);
  const f0 = t.media.style.filter; tween(200, EASE.out, (u) => { t.media.style.filter = u < 1 ? f0 : ""; }).catch(() => {}); }
// ───────── the rush's world blur + fake parallax (same three strips as Deva's Fists of Fury: the hall floor blurred and
// mirrored into a seamless tile, dust smears, bright streaks), streaming against the Gate's charge
// game: not drawn (the board blur would blur the battlers too; the parallax strip covers the floor during the rush)
const dgBlur = (px, ms) => { const f = $("fieldgl"); if (!f || IN_GAME) return Promise.resolve(); const m = /blur\(([\d.]+)px\)/.exec(f.style.filter || ""), b0 = m ? +m[1] : 0;
  return tween(ms, EASE.sine, (u) => { const b = lerp(b0, px, u); f.style.filter = b > .05 ? `blur(${b.toFixed(2)}px)` : ""; }); };
let DG_TEX = null;
async function dgTextures() { if (DG_TEX) return DG_TEX;
  const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = M.sprites.tg_bg; });
  const TW = 1024, TH = 512, mk = () => { const c = document.createElement("canvas"); c.width = TW * 2; c.height = TH; return c; };
  const far = mk(), fx = far.getContext("2d");
  if (img) { const sy = img.height * .42, sh = img.height * .38; fx.filter = "blur(5px) brightness(.62) saturate(.9)";
    fx.drawImage(img, 0, sy, img.width, sh, 0, 0, TW, TH); fx.save(); fx.translate(TW * 2, 0); fx.scale(-1, 1); fx.drawImage(img, 0, sy, img.width, sh, 0, 0, TW, TH); fx.restore(); fx.filter = "none"; }
  else { fx.fillStyle = "#2a2238"; fx.fillRect(0, 0, TW * 2, TH); }
  const streaks = (c, n, rgb, a0, a1, w0, w1, l0, l1) => { const x = c.getContext("2d"), R = MOVE_RNG;
    for (let i = 0; i < n; i++) { const y = R() * TH, len = l0 + R() * (l1 - l0), w = w0 + R() * (w1 - w0), x0 = R() * TW * 2, a = a0 + R() * (a1 - a0);
      for (const ox of [0, -TW * 2, TW * 2]) { const g = x.createLinearGradient(x0 + ox, 0, x0 + ox + len, 0); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(.5, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = g; x.fillRect(x0 + ox, y - w / 2, len, w); } } return c; };
  DG_TEX = { far: far.toDataURL("image/jpeg", .85), mid: streaks(mk(), 70, "205,180,165", .12, .32, 6, 26, 220, 700).toDataURL(), near: streaks(mk(), 46, "255,235,220", .25, .6, 1.5, 4, 260, 900).toDataURL() };
  return DG_TEX; }
// fades in over the field, streams for ms, fades out and removes itself
function dgParallax(op, speed, dir, ms) { if (IN_GAME) { if (op > 0 && typeof meParallaxOn === "function") meParallaxOn({ op, speed, dir, dur: ms + 260 }); return null; }
  if (FAST || op <= 0) return null;
  const box = document.createElement("div"); box.className = "dgpar"; Object.assign(box.style, { position: "absolute", overflow: "hidden", pointerEvents: "none", opacity: 0 });
  $("field").insertBefore(box, $("fground"));
  const L = [["far", .55, 1], ["mid", 1.25, .9], ["near", 2.6, .8]].map(([k, sp, o]) => { const d = document.createElement("div");
    Object.assign(d.style, { position: "absolute", inset: 0, backgroundRepeat: "repeat-x", opacity: o, mixBlendMode: k === "far" ? "normal" : "screen" }); box.appendChild(d); return { k, sp, d }; });
  dgTextures().then((T) => L.forEach((l) => { l.d.style.backgroundImage = `url(${T[l.k]})`; }));
  let off = 0, last = performance.now();
  tween(ms + 260, EASE.lin, (u) => { const now = performance.now(); off += dir * speed * (now - last); last = now; const tm = u * (ms + 260);
    const w = W * 1.6 / FCAM.z, h = H * 1.6 / FCAM.z; Object.assign(box.style, { left: (FCAM.x - w / 2) + "px", top: (FCAM.y - h / 2) + "px", width: w + "px", height: h + "px" });
    for (const l of L) { l.d.style.backgroundSize = `auto ${h}px`; l.d.style.backgroundPosition = `${(off * l.sp).toFixed(1)}px 0`; }
    box.style.opacity = op * Math.min(1, tm / 120, (ms + 260 - tm) / 260); }).catch(() => {}).then(() => box.remove());
  return box; }

// a Turn in-between frame laid over the look's idle video (900 x 938 canvas, same density / foot row as the idle, hinge at x 356)
// game: the frame replaces the look on the stage (anchors from the page's offsets: face frame foot at 416 of 900, the back's mirrored at 225.7)
const DG_FRAME_ANCHOR = { face: [.4623, .9915], back: [.2508, .9915] };
function turnFrame(g, key, blur = 0) { if (IN_GAME) { const back = g === GSB; DG.tex = g && key && M.sprites[key] ? { url: M.sprites[key], anchor: DG_FRAME_ANCHOR[back ? "back" : "face"], flip: back ? -1 : 1 } : null; return; }
  for (const a of [ACT.gateF, ACT.gateB]) { const im = a && a.body.querySelector("img.dgturn"); if (im && (!g || a !== g)) { im.remove(); a.media.style.opacity = ""; } }
  if (!g || !key || IN_GAME || !M.sprites[key]) return; let im = g.body.querySelector("img.dgturn");
  if (!im) { im = document.createElement("img"); im.className = "dgturn"; g.body.style.position = "relative"; g.body.appendChild(im); }
  // frames are drawn face-side, hinge (slab foot centre) at x 302 of the 900 canvas = the face slab; over the back look they are
  // mirrored. Shifts (canvas units, body is flipped so negative = screen right) measured against the idle slabs in both views
  const k = g.pxK, w = 900 * k, h2 = 938 * k, back = g === ACT.gateB; im.src = M.sprites[key];
  Object.assign(im.style, { position: "absolute", left: ((g.wb - w) / 2 + (back ? -140 : -60) * k) + "px", transform: back ? "scaleX(-1)" : "", top: (g.hb - h2) + "px", width: w + "px", height: h2 + "px", pointerEvents: "none", filter: blur ? `blur(${blur}px)` : "" });
  // keep the current look until the frame has decoded, so a cold first frame never blanks the Gate
  if (im.complete && im.naturalWidth) g.media.style.opacity = 0; else im.onload = () => { if (im.isConnected) g.media.style.opacity = 0; }; }
// warm the in-between frames once so the swing never waits on a decode
if (IN_GAME && DGS) for (const k of ["gate_turn1", "gate_turn2", "gate_turn3", "gate_ram"]) if (M.sprites[k]) DGS.preloadAnimTexture(M.sprites[k]);
if (!IN_GAME) setTimeout(() => { for (const k of ["gate_turn1", "gate_turn2", "gate_turn3"]) if (M.sprites[k]) { const i = new Image(); i.src = M.sprites[k]; i.decode().catch(() => {}); } }, 0);

// ───────── the game: hand the stand-ins to the stage every frame, draw the Gate's afterimages
if (IN_GAME && DGS) {
  const DG0 = Object.assign({}, meRaw(DG)); let first = true;
  const op = (a) => { const o = parseFloat(a.el.style.opacity); return Number.isFinite(o) ? o : 1; };
  const rgb = (s) => (s ? String(s).split(",").map((v) => Math.max(0, Math.min(1, Number(v) / 255))) : null);
  TRK.push({ t0: 0, t1: 1e12, fn: () => { if (PHASE !== "play") return;
    if (first) { first = false; Object.assign(meRaw(DG), DG0); }   // the dry run left its end state; steps replay from here
    const A = DGS.ANIM, F = meRaw(GSF), B = meRaw(GSB);
    A.on = true; A.dx = (F.dx + B.dx) * KP; A.dy = (F.dy + B.dy) * KP; A.air = ((F.lift || 0) - (F.bob || 0) + (B.lift || 0) - (B.bob || 0)) * KP;
    A.rot = ((F.rot || 0) + (B.rot || 0)) * MIR(); A.kx = (F.kx ?? 1) * (B.kx ?? 1); A.ky = (F.ky ?? 1) * (B.ky ?? 1); A.alpha = op(F) * op(B);
    A.tex = DG.tex || null; A.heat = DG.glow > .01 ? { v: DG.glow, rgb: rgb(DG.heatRgb) } : null; A.forceFront = DG.forceFront || null; } });
  ME_CLEANUP.push(() => { try { DGS.resetAnim(); } catch (e) {} });
  // afterimages of the Gate: the look's current picture (idle frame or the charge pose), tinted once per picture, on the floor layer
  const BAKE = new Map();
  const tinted = (src, filter) => { let m = BAKE.get(src); if (!m) BAKE.set(src, m = new Map()); let c = m.get(filter); if (c) return c;
    const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height; if (!w || !h) return null;
    c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.filter = filter || "none"; x.drawImage(src, 0, 0, w, h); m.set(filter, c); return c; };
  const ghost = (a, { opacity = .5, ms = 380, filter = "brightness(1.6) saturate(.4)" } = {}) => { if (PHASE !== "dry") return; const r = meRaw(a), f = FOOT[r.id];
    const s = { dx: r.dx, dy: r.dy, air: (r.lift || 0) - (r.bob || 0), rot: (r.rot || 0) * MIR(), kx: r.kx ?? 1, ky: r.ky ?? 1 };
    addP("field", { x: f.x + s.dx, y: f.y + s.dy - s.air, life: ms, comp: "source-over", draw: (c, q, u) => { const t = DGS.LOOK.gate && DGS.LOOK.gate(), m = t && t.mesh; if (!m || m.destroyed) return;
      const src = m.texture && m.texture.baseTexture && m.texture.baseTexture.resource && m.texture.baseTexture.resource.source; const img = src && tinted(src, filter); if (!img) return;
      const sc = (r.geo ? r.geo.scale * r.geo.drawn.m : 1.9 * KP) / KP;   // mockup px per art px (the look at rest, where the camera draws it)
      const w = img.width * sc, h = img.height * sc; c.save(); c.globalAlpha = opacity * (1 - EASE.sine(u)); c.translate(q.x, q.y); if (s.rot) c.rotate(s.rot * Math.PI / 180);
      c.scale(Math.sign(m.scale.x) * s.kx, s.ky); c.drawImage(img, -m.anchor.x * w, -m.anchor.y * h, w, h); c.restore(); } }); };
  const base = afterimage; afterimage = (a, o) => (a === GSF || a === GSB ? ghost(a, o) : base(a, o));
}
