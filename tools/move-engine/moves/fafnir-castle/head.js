// ═════════ Fafnir Castle roster — family head (move-engine). Round 1, 2026-12-12.
// Every action in the castle that still played the default animation: Iron Colossus, Iron Scrap Pile, Dire Orc, Dragon
// Guard, Fafnir's two Drakes, Roo's Empty Stare and Fafnir's Spellbreaker Roar. One monster on the field per move (the page
// shows the caster of the chosen move; the game: the action's caster). Budgets (user 12-12): Reassemble HIGH, Grinding
// Quake MEDIUM, the rest standard.
const GROUPS = { colossus: "Iron Colossus", scrap: "Iron Scrap Pile", orc: "Dire Orc", guard: "Dragon Guard", flame: "Flame Drake · Fafnir's summon",
  volt: "Lightning Drake · Fafnir's summon", roo: "Roo", fafnir: "⭐️ Fafnir" };
const IN_GAME = typeof TARGETS !== "undefined";
// who acts: the move's monster (page: the actor with that id; the game: the action's caster)
// (the game: the build passes the move's monster as cfg.who; CUR is the page's chosen move)
const whoOf = () => (IN_GAME ? ME_CFG.who : SK[CUR] && SK[CUR].who) || "colossus";
const MON = () => moveCaster();
// Reassemble's end look: the page's Colossus actor at the pile's spot (the game: the same token once transform_into swaps it)
const ACT_COL = () => (IN_GAME ? CASTER : ACT.colossus);
const HEROES = () => (IN_GAME ? TARGETS : PARTY);
// a single-target move's hero: the page's "Target" select (default Zarg), the game's first target
const HERO_NAMES = ["Hina", "Zarg", "Keren", "Blanche"];
const TGT_OPT = () => TO("tgt", "Target", HERO_NAMES, 1);
const tgtOf = (C) => (IN_GAME ? TARGETS[0] : PARTY[tv(C, "tgt") ?? 1] || PARTY[0]);
const nOf = (C, n) => HEROES().slice(0, Math.max(1, Math.min(n, HEROES().length)));

// points on each monster's art, as fractions of its canvas (u from the art's left, v from its top; the art faces left and
// the enemy side mirrors it). Read off the shipped idle frames / token art.
const FC_PT = {
  colossus: { eye: [.69, .27], core: [.64, .42], fist: [.94, .71], sword: [.22, .64], foot: [.6, .86], top: [.6, .12] },
  scrap: { core: [.55, .72], top: [.6, .5], foot: [.55, .86] },
  orc: { mouth: [.33, .33], axe: [.68, .08], hand: [.32, .42], foot: [.5, .97] },
  guard: { mouth: [.2, .22], blade: [.88, .7], hand: [.6, .66], foot: [.4, .97] },
  flame: { mouth: [.06, .8], claw: [.42, .9], back: [.6, .3], foot: [.5, .97] },
  volt: { mouth: [.2, .2], claw: [.34, .55], foot: [.5, .97] },
  roo: { lantern: [.43, .05], face: [.36, .42], foot: [.5, .97] },
  fafnir: { mouth: [.05, .62], chest: [.3, .55], wing: [.55, .15], foot: [.4, .95] },
  hilde: { mouth: [.47, .52], chest: [.5, .63], wing: [.2, .2], foot: [.5, .95] },   // ⭐️ Hilde-Fafnir (game only: her Spellbreaker Roar)
};
// a.fc: whose points to use when one token shows another monster's art (the game's Reassemble: the pile token, posed as the Colossus)
function apt(a, k) { const p = (FC_PT[a.fc] || FC_PT[a.id] || FC_PT[whoOf()] || {})[k] || [.5, .5], fl = a.flip < 0 ? -1 : 1;
  return { x: OX(a) + (p[0] - .5) * wid(a) * fl * (a.kx ?? 1), y: OY(a) - (1 - p[1]) * hgt(a) * (a.ky ?? 1) - (a.lift || 0) }; }
// colours
const IRON = "190,196,210", RUST = "170,120,90", DUSTC = "170,150,135", GRIT = "190,172,138", GOLDEYE = "255,214,90", EARTH = "196,150,96",
  FIREC = "255,120,40", EMBERC = "255,170,70", BOLTC = "150,215,255", BOLTW = "235,248,255", PALE = "225,232,255", AIRC = "200,240,225", ARCANE = "176,140,255";

// ───────── results + hits (page stand-ins for Battle Director's own numbers / statuses)
const landed = (t, p = 1) => { if (IN_GAME) { const m = moveResult(t); if (m) return m.hit; } return p >= 1 || MOVE_RNG() < p; };
function statusTag(t, text, rgb) { if (FAST || IN_GAME) return; const p = FCAM.screen(head(t)); const n = document.createElement("div");
  Object.assign(n.style, { position: "absolute", left: p.x + "px", top: (p.y - 6) + "px", transform: "translate(-50%,-100%)", font: "700 15px Signika, sans-serif", color: `rgb(${rgb})`,
    letterSpacing: ".06em", textShadow: "0 2px 0 #000, 0 0 6px #000", whiteSpace: "nowrap", zIndex: 61, opacity: 0 });
  DNL.appendChild(n); n.textContent = text;
  tween(1500, EASE.lin, (u) => { n.style.opacity = u < .15 ? u / .15 : u > .75 ? (1 - u) / .25 : 1; n.style.top = (p.y - 6 - 18 * u) + "px"; }).catch(() => {}).then(() => n.remove()); }
function missFx(t) { sfx("miss", .5); statusTag(t, "Miss", "220,220,220"); slide(t, 22, 160).then(() => slide(t, 0, 300, 0)).catch(() => {}); }
// one hit on a hero: clip + number + the game's hurt reaction (or a miss)
function hitHero(t, dmg, el, { key = "001_hit_physical", scale = 1, at = null, p = 1, tier = "normal", flip = false, filter = "" } = {}) {
  if (!landed(t, p)) { missFx(t); return false; }
  if (key) clip(key, at || center(t), { scale: t.s * scale, flip, z: 4000, filter }); dmgNum(t.id, numAt(t), dmg, { element: el }); hitReact(t, tier); return true; }
const resOpt = (opts = ["hit", "miss"]) => TO("res", "Result", opts, 0);
const hitP = (C) => (tv(C, "res") === 1 ? 0 : 1);

// a pixelfx clip with flip / rotation / length (from the Dragon's Gate head). len = drawn length from the anchor along +x.
// steer (from the Dragon's Gate head): { a } = the clip's angle, moved by a tween; the page turns its <video> elements, the game
// reads steer.a every frame (the tween replays during playback), so a sweeping cone turns in the game too.
function gfx(key, pt, { h = 0, len = 0, flip = false, rot = 0, rate = 1, loop = false, sy = 1, z = 3990, filter = "", steer = null } = {}) {
  const c = M.clips["px_" + key + "_front"]; if (!c) return { els: [], stop: () => Promise.resolve() };
  const k = len ? len / ((1 - c.ax) * c.w * .55) : h / (c.h * .55);
  const o = { scale: k, rate, flip, rot, loop, sy, filter };
  const L = []; if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }));
  L.push(clip("px_" + key + "_front", pt, IN_GAME && z < 335 ? { ...o, parent: $("fground") } : { ...o, z }));
  if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", pt, { ...o, z: z + 1, blend: "plus-lighter" }));
  if (IN_GAME && steer) for (const q of L.map((l) => l.game).filter(Boolean)) q.live = () => ({ x: q.x, y: q.y, w: q.w, rot: (steer.a == null ? rot : steer.a) * Math.PI / 180 });
  return { els: L.map((l) => l.el).filter(Boolean), stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }

// ───────── floor + body pieces
function floorDust(pt, { n = 16, s = 1, rgb = DUSTC, dir = 0 } = {}) { for (let i = 0; i < n; i++) { const sx = dir || (i % 2 ? 1 : -1);
  addP("field", { x: pt.x + rnd(-20, 20) * s, y: pt.y + rnd(-6, 6) * s, vx: sx * rnd(.08, .32) * s, vy: rnd(-.05, -.01), drag: .985, life: rnd(700, 1400), r: rnd(10, 26) * s,
    draw: (c, q, u) => glow(c, q.x, q.y, q.r * (1 + u), rgb, .32 * (1 - u)) }); } }
// pebbles kicked up from a point
function pebbles(pt, { n = 10, s = 1, rgb = "110,92,80", up = .5 } = {}) { for (let i = 0; i < n; i++) addP("hit", { x: pt.x + rnd(-14, 14) * s, y: pt.y, vx: rnd(-.25, .25) * s, vy: -rnd(up * .5, up) * s, g: .0016, life: rnd(500, 900), r: rnd(2, 5) * s,
  draw: (c, q, u) => { c.fillStyle = `rgba(${rgb},${1 - u * u})`; c.fillRect(q.x - q.r / 2, q.y - q.r / 2, q.r, q.r); } }); }
// grit falling from the top of the screen (a quake shakes the ceiling)
function ceilingGrit(n = 30, { rgb = GRIT } = {}) { for (let i = 0; i < n; i++) addP("hit", { x: rnd(0, W), y: rnd(-60, 40), vx: rnd(-.01, .01), vy: rnd(.15, .4), g: .0012, life: rnd(1000, 1900), r: rnd(1.5, 4),
  draw: (c, q, u) => { c.fillStyle = `rgba(${rgb},${1 - u})`; c.fillRect(q.x, q.y, q.r, q.r); } }); }
// a crack line racing along the floor from p to q (drawn on the ground layer, glowing at the tip)
function floorCrack(p, q, { ms = 380, life = 1400, rgb = "60,46,40", hot = "255,190,110", w = 3 } = {}) {
  const n = 9, pts = [[0, 0]]; for (let i = 1; i < n; i++) pts.push([i / n + rnd(-.02, .02), rnd(-14, 14)]); pts.push([1, 0]);
  const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  const at = (f, o) => ({ x: p.x + dx * f - uy * o, y: p.y + dy * f + ux * o * .45 });
  addP("ground", { x: p.x, y: p.y, life, draw: (c, _, u) => { const k = Math.min(1, u * life / ms), a = u > .7 ? (1 - u) / .3 : 1; c.lineCap = "round";
    c.strokeStyle = `rgba(${rgb},${.9 * a})`; c.lineWidth = w; c.beginPath(); let last = null;
    for (const [f, o] of pts) { if (f > k) break; const P2 = at(f, o); c[last ? "lineTo" : "moveTo"](P2.x, P2.y); last = P2; } c.stroke();
    if (last && k < 1) glow(c, last.x, last.y, 16, hot, .8 * a); } }); }
// a jagged lightning arc from p to q, re-drawn every frame while it lives
function boltArc(p, q, { life = 260, w = 3, rgb = BOLTC, segs = 9, jag = 26 } = {}) { addP("hit", { x: p.x, y: p.y, life, draw: (c, _, u) => {
  const a = u > .6 ? (1 - u) / .4 : 1, dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const path = [[p.x, p.y]]; for (let i = 1; i < segs; i++) { const f = i / segs, o = rnd(-jag, jag) * Math.sin(f * Math.PI); path.push([p.x + dx * f + nx * o, p.y + dy * f + ny * o]); } path.push([q.x, q.y]);
  for (const [lw, col, al] of [[w * 4, rgb, .28], [w * 1.6, rgb, .9], [w * .7, BOLTW, 1]]) { c.strokeStyle = `rgba(${col},${al * a})`; c.lineWidth = lw; c.lineJoin = "round"; c.beginPath();
    path.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y)); c.stroke(); } } }); }
// lines rising off a body (the Scrap Pile "constantly reassembling itself" motes, a buff strip, etc.)
function risingLines(a, { n = 10, rgb = GOLDEYE, spread = .5, life = 900, len = 26 } = {}) { for (let i = 0; i < n; i++) { const x = OX(a) + rnd(-spread, spread) * wid(a), y = OY(a) - rnd(.05, .5) * hgt(a);
  addP("field", { x, y, vy: -rnd(.06, .14), life: life * rnd(.8, 1.2), l: len * rnd(.6, 1.2), draw: (c, q, u) => { const al = Math.sin(u * Math.PI) * .8; c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = 1.6; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x, q.y + q.l); c.stroke(); } }); } }
// a heavy footstep: thud, small shake, dust at the foot
function thudStep(a, { vol = .35, px = 3 } = {}) { sfx("stomp", vol); shake(px, 160); floorDust(feetPt(a), { n: 6, s: a.s * .8 }); }
const feetPt = (a) => apt(a, "foot");
// a heavy walk: n steps with a sink on each, from where it stands to (x, y)
async function trudge(a, x, y, { steps = 2, ms = 760, sink = 6, px = 3 } = {}) { const x0 = OX(a), y0 = OY(a), per = ms / steps;
  for (let i = 1; i <= steps; i++) { const tx = lerp(x0, x, i / steps), ty = lerp(y0, y, i / steps); sfx("dash", .25);
    await moveActor(a, tx, ty, per, EASE.sine, { hop: sink }); thudStep(a, { px }); } }
// the strike-back walk home for a heavy body (no hop sound)
async function trudgeHome(a, { steps = 2, ms = 700 } = {}) { await trudge(a, a.x, a.y, { steps, ms, sink: 4, px: 2 }); }
// a glowing eye glint (the Colossus's visor, Roo's lantern)
function glint(pt, { rgb = GOLDEYE, r = 26, ms = 520, rays = 4 } = {}) { addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, q, u) => { const k = Math.sin(u * Math.PI);
  glow(c, q.x, q.y, r * (1 + u), rgb, .9 * k); c.strokeStyle = `rgba(255,255,240,${k})`; c.lineWidth = 2;
  for (let i = 0; i < rays; i++) { const an = i * Math.PI / rays * 2 + u * .6, L = r * 1.8 * k; c.beginPath(); c.moveTo(q.x - Math.cos(an) * L, q.y - Math.sin(an) * L); c.lineTo(q.x + Math.cos(an) * L, q.y + Math.sin(an) * L); c.stroke(); } } }); }
// a repeating beat on the move's clock, the page's setInterval (the game's dry run runs on a virtual clock: real timers never
// fire in it). First call after ms, then every ms, until stop().
function every(ms, fn) { const o = { on: true }; (async () => { try { while (o.on) { await wait(ms); if (o.on) fn(); } } catch (e) {} })();
  return { stop: () => { o.on = false; } }; }
// a soft pulsing glow held on a point; returns { stop }
// Time-based (game port 12-12): fades in over 330 ms, out over 280 ms from stop(), by the particle's own age, so the game's
// recorded playback draws it the same as the page (the page's old per-frame .05 / .06 steps = the same at 60 fps).
function holdGlow(ptFn, { rgb = GOLDEYE, r = 40, a = .6, pulse = 260 } = {}) { const o = { stopAge: null, vt0: IN_GAME ? VT : 0, age: 0 };
  const IN = 330, OUT = 280, kOf = (t) => Math.min(1, t / IN) * (o.stopAge == null ? 1 : Math.max(0, 1 - (t - o.stopAge) / OUT));
  addP("hit", { x: 0, y: 0, life: 1e9, update: (p) => { o.age = IN_GAME ? VT - o.vt0 : p.t; if (o.stopAge != null && o.age >= o.stopAge + OUT) p.dead = true; },
    draw: (c, p) => { const q = ptFn(), s = 1 + .18 * Math.sin(p.t / pulse); glow(c, q.x, q.y, r * s, rgb, a * kOf(p.t)); } });
  return { stop: () => { if (o.stopAge == null) o.stopAge = IN_GAME ? VT - o.vt0 : o.age; } }; }
// a sound wave ring travelling out from a point toward the party
function waveRing(pt, { rgb = AIRC, r1 = 520, ms = 620, w = 5, sy = .55 } = {}) { addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, q, u) => { const r = 20 + (r1 - 20) * EASE.outCubic(u);
  c.strokeStyle = `rgba(${rgb},${.85 * (1 - u)})`; c.lineWidth = w * (1 - u * .6); c.beginPath(); c.ellipse(q.x, q.y, r, r * sy, 0, -Math.PI * .42, Math.PI * .42); c.stroke(); } }); }

// ───────── Reassemble: the pile's pieces fly up into the Colossus. Both arts share one 410 x 449 canvas (feet row 387), so
// a piece is a square of the pile art that flies to a square of the Colossus art. Tiles with no paint are skipped.
const RA = { ready: false, src: [], dst: [], imgP: null, imgC: null, cw: 410, ch: 449 };
function raTiles(img, T) { const cv = document.createElement("canvas"); cv.width = img.naturalWidth; cv.height = img.naturalHeight; const x = cv.getContext("2d"); x.drawImage(img, 0, 0);
  let d; try { d = x.getImageData(0, 0, cv.width, cv.height).data; } catch (e) { d = null; }
  const out = []; for (let ty = 0; ty < cv.height; ty += T) for (let tx = 0; tx < cv.width; tx += T) { let n = 0, tot = 0;
    if (d) for (let yy = ty; yy < Math.min(cv.height, ty + T); yy += 3) for (let xx = tx; xx < Math.min(cv.width, tx + T); xx += 3) { tot++; if (d[(yy * cv.width + xx) * 4 + 3] > 40) n++; }
    if (!d || n / Math.max(1, tot) > .18) out.push({ tx, ty }); }
  return out; }
function raPrep(T) { if (typeof Image === "undefined" || !M.sprites.ra_pile || !M.sprites.ra_col) return Promise.resolve(false);
  if (RA.ready && RA.T === T) return Promise.resolve(true);
  if (RA.imgP && RA.imgC) { RA.T = T; RA.src = raTiles(RA.imgP, T); RA.dst = raTiles(RA.imgC, T); RA.ready = RA.src.length > 0 && RA.dst.length > 0; return Promise.resolve(RA.ready); }
  const load = (src) => new Promise((ok) => { const i = new Image(); if (IN_GAME) i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  return Promise.all([load(M.sprites.ra_pile), load(M.sprites.ra_col)]).then(([p, c]) => { if (!p || !c) return false;
    RA.imgP = p; RA.imgC = c; RA.T = T; RA.src = raTiles(p, T); RA.dst = raTiles(c, T); RA.ready = RA.src.length > 0 && RA.dst.length > 0; return RA.ready; }); }
// screen point of an art pixel on actor a (art faces left, mirrored on the enemy side)
function artPt(a, ax, ay) { const k = wid(a) / RA.cw, fl = a.flip < 0 ? -1 : 1; return { x: OX(a) + (ax - RA.cw / 2) * k * fl, y: OY(a) - (RA.ch - ay) * k - (a.lift || 0), k, fl }; }
// one particle draws every piece. Phases (ms from start): hold on the pile, lift (rise + tumble), hover, fly home in order.
function raPieces(pile, col, { lift = 520, hover = 280, fly = 900, each = 420, order = 0, rise = 46 } = {}) {
  if (!RA.ready) return { life: 0 };
  const S = RA.src.slice(), D = RA.dst.slice(), n = Math.max(S.length, D.length), T = RA.T;
  const pairs = []; for (let i = 0; i < n; i++) pairs.push({ s: S[i % S.length], d: D[i % D.length] });
  // order: 0 = feet first (bottom-up), 1 = scattered
  if (order === 0) pairs.sort((a, b) => b.d.ty - a.d.ty + rnd(-T * 1.5, T * 1.5)); else pairs.sort(() => MOVE_RNG() - .5);
  const span = Math.max(1, fly - each);
  pairs.forEach((p, i) => { p.t0 = lift + hover + span * i / Math.max(1, pairs.length - 1); p.up = rise * rnd(.4, 1.3); p.spin = rnd(-2.4, 2.4); p.arc = rnd(30, 90); p.jx = rnd(-10, 10); });
  const life = lift + hover + fly + 60;
  addP("hit", { x: 0, y: 0, life, comp: "source-over", draw: (c, q) => { const ms = q.t;
    for (const p of pairs) { const A = artPt(pile, p.s.tx + T / 2, p.s.ty + T / 2), B = artPt(col, p.d.tx + T / 2, p.d.ty + T / 2);
      const lu = EASE.outCubic(clamp(ms / lift, 0, 1)), hv = Math.sin(ms / 140 + p.jx) * 2;
      let x = A.x + p.jx * lu * A.k, y = A.y - p.up * lu * A.k + hv * lu, rot = p.spin * lu * .35, k = 0;
      if (ms > p.t0) { const f = clamp((ms - p.t0) / each, 0, 1), e = f < .5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2;
        x = lerp(x, B.x, e); y = lerp(y, B.y, e) - Math.sin(f * Math.PI) * p.arc * A.k; rot = lerp(rot, 0, e); k = clamp((f - .55) / .45, 0, 1); }
      const sz = T * A.k;
      c.save(); c.translate(x, y); c.rotate(rot); c.scale(A.fl, 1);
      if (k < 1) { c.globalAlpha = 1 - k; c.drawImage(RA.imgP, p.s.tx, p.s.ty, T, T, -sz / 2, -sz / 2, sz, sz); }
      if (k > 0) { c.globalAlpha = k; c.drawImage(RA.imgC, p.d.tx, p.d.ty, T, T, -sz / 2, -sz / 2, sz, sz); }
      c.restore(); } } });
  return { life, pairs, lift, hover, fly, each };
}
// the game: Reassemble's two arts are read (cut into pieces) before the dry run, which cannot wait for an image load
if (IN_GAME && ME_CFG.who === "scrap" && ME_CFG.reassemble) {
  ME_PRELOAD.push(raPrep(ME_CFG.reassemble));
  // the Colossus token's own art starts loading now (not awaited): the move lasts ~5 s, so the token transform_into makes
  // at the end draws at once instead of leaving a gap while its video loads
  try { const src = game.actors?.getName?.("Iron Colossus")?.prototypeToken?.texture?.src; if (src) Promise.resolve(loadTexture(src)).catch(() => {}); } catch (e) {}
}
