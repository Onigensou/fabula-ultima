// ═════════ Dragon's Gate (Fafnir Castle elite) — family head (move-engine). Round 1, 2026-12-10.
// The Gate is ONE token with two looks: its face (the dragon bursting out of the wall) seen from the Front, its back plating
// (wall + tail) seen from Behind. Each client sees one side (dragons-gate-view.js); while an action plays every client slides
// to the side it lands on. So each move is staged on ONE side: Front moves on the face look, Behind moves on the back look.
// Page: the two looks are two actors (ACT.gateF / ACT.gateB, the shipped idle videos at their measured spots), one shown.
// Game: both are the Gate token; the look on screen is drawn by dragons-gate-stage.js (port note on the page).
// Stage-local reference px (1682 x 788 stage of the 4000 x 1333 hall). Front = LEFT in this fight (FRONT_DIR -1).
const GROUPS = { face: "Face · moves in Front", back: "Back · moves Behind", both: "Either side", over: "Overdrive" };
const IN_GAME = typeof TARGETS !== "undefined";
const FRONT_DIR = -1;
// the camera on each side (dragons-gate-view VIEW.screenWall: the wall at x 1262 / 490 of a 1682 screen)
const DG_VIEW = { front: { x: 9, y: 394 }, behind: { x: 781, y: 394 } };
const DG = { view: "front", glow: 0 };
const gateF = () => (IN_GAME ? CASTER : ACT.gateF);
const gateB = () => (IN_GAME ? CASTER : ACT.gateB);
const gateOn = () => (DG.view === "front" ? gateF() : gateB());
// points on a look, as offsets (in drawn px) from the look's wall foot. Measured on the in-game 1080p proof (r5).
// face: the maw (r2: re-measured on the jaw opening), the lower claw tips, the breach; back: the tail tip, the hole the tail comes out of, the top edge.
const DG_PT = { maw: [-556, -392], claw: [-410, -70], breach: [-120, -300], top: [-60, -1250], tail: [500, -195], hole: [60, -520], btop: [40, -1250] };
const FOOT = { gateF: { x: 532.1, y: 661.3 }, gateB: { x: 243.9, y: 647.2 } };
// the point follows the look's lean too (rotate about the actor's bottom-centre pivot, as setPos does)
function gpt(g, k) { const o = DG_PT[k], f = FOOT[g.id] || { x: OX(g), y: OY(g) }; const x = f.x + g.dx + o[0], y = f.y + g.dy + o[1] - (g.lift || 0);
  const r = (g.rot || 0) * Math.PI / 180; if (!r) return { x, y }; const px = OX(g), py = OY(g) - (g.lift || 0), ux = x - px, uy = y - py;
  return { x: px + ux * Math.cos(r) - uy * Math.sin(r), y: py + ux * Math.sin(r) + uy * Math.cos(r) }; }
// the point as it will be at lean deg (aim ahead of a lean that is still running)
function gptAt(g, k, deg) { const r0 = g.rot; g.rot = deg; const p = gpt(g, k); g.rot = r0; return p; }
const RED_HOT = "255,86,40", EMBER = "255,150,60", STONE = "150,120,110", DUSTC = "170,150,135", IRON = "190,196,210";
// targets: Front heroes / Behind heroes on the page (the game: the action's targets)
const frontHeroes = () => (IN_GAME ? TARGETS : PARTY.filter((p) => p.side === "front"));
const behindHeroes = () => (IN_GAME ? TARGETS : PARTY.filter((p) => p.side === "behind"));
// the page's results (the game passes BD's real result per target)
const landed = (t, p = 1) => { if (IN_GAME) { const m = moveResult(t); if (m) return m.hit; } return p >= 1 || MOVE_RNG() < p; };

// ───────── pieces
// a pixelfx clip with flip / rotation (shared pxfx() has neither). len = drawn length from the anchor along the clip's +x.
function gfx(key, pt, { h = 0, len = 0, flip = false, rot = 0, rate = 1, loop = false } = {}) {
  const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const k = len ? len / ((1 - c.ax) * c.w * .55) : h / (c.h * .55);
  const o = { scale: k, rate, flip, rot, loop };
  const L = []; if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }));
  L.push(clip("px_" + key + "_front", pt, { ...o, z: 3990 }));
  if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", pt, { ...o, z: 3991, blend: "plus-lighter" }));
  return { els: L.map((l) => l.el).filter(Boolean), stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) };
}
// the cracks in the wall heat up: a red-orange rim + brightness on the look (game: a filter on the look's mesh)
function heat(g, to, ms = 500, rgb = RED_HOT) { const a0 = DG.glow; return tween(ms, EASE.sine, (t) => { DG.glow = lerp(a0, to, t); applyHeat(g, rgb); }); }
function applyHeat(g, rgb = RED_HOT) { if (!g || !g.media || IN_GAME) return; const v = DG.glow;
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
  return { stop: () => { o.on = false; } }; }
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
  for (let i = 0; i < n; i++) clip("px_dg_celdust_front", { x: f.x + g.dx + rnd(span[0], span[1]), y: f.y + g.dy + rnd(-6, 10) }, { scale: s * rnd(.8, 1.15), flip: dir < 0, z: 3990 }); }
// a steady stream of it while the Gate moves; returns { stop }
function dustStream(g, dir, perSec, o = {}) { const st = { on: perSec > 0 }; (async () => { while (st.on && !FAST) { celDust(g, dir, o); await wait(1000 / perSec); } })(); return { stop: () => { st.on = false; } }; }
// a flattened hero peels up off the floor: stretch up, overshoot, wobble, settle, little shake
async function peelUp(t) { t.flat = false; sfx("boing", .45);
  await squash(t, .8, 1.3, 140, EASE.out); await squash(t, 1.14, .86, 110, EASE.sine); await squash(t, .95, 1.06, 100, EASE.sine); await squash(t, 1, 1, 160, EASE.outBack);
  const x0 = t.dx; for (const d of [5, -4, 3, 0]) await slide(t, x0 + d, 45, t.dy); if (t.el) t.el.style.zIndex = Math.round(t.y); }
