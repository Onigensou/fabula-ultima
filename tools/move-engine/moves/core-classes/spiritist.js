// ═════════ Spiritist (core rulebook) — spiritual spells. Loads after head.js. HOST-NEUTRAL (move-engine).
// One visual language for the class: the soul leaves the body. Blanche's outline glows pale teal, a soul wisp (a small
// teal-white flame with a trailing tail) rises out of her chest, hangs above her head, then flies to each target and
// becomes the spell's own form there. Wards are drawn as shapes (no text): Aura = an arcane-blue rune veil that wraps
// the body (Magic Defense), Barrier = a pale solid plate that stands in front of it (Defense).
// The game's take (play_animation variant JSON): { opt: "Slow"|"Weak"|"Dazed"|"Shaken"|"Might"|…, opp: 0|1 }
const SP_SOUL = "150,235,220", SP_WHITE = "240,255,252", SP_BLUE = "110,160,255", SP_PALE = "255,244,214", SP_GOLD = "255,222,140", SP_RED = "255,70,50", SP_HEART = "255,150,190";
const SP_GV = (() => { if (TF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const spOpt = (C, key, names) => { if (SP_GV && SP_GV.opt && names.includes(SP_GV.opt)) return SP_GV.opt; return names[tv(C, key)] || names[0]; };
const spOpp = (C) => (SP_GV && SP_GV.opp != null ? +SP_GV.opp === 1 : tv(C, "opp") === 1);
const SPI = () => WA();
const spAllies = (C) => (TF_PAGE ? tfAllies().slice(0, Math.max(1, tv(C, "n") || 1)) : TARGETS);
const spFoes = (C) => ccTargets(C);
// did the spell land on this target? the game's real Magic Check; the page's "result" switch (first target only, so a multi-target page run shows both)
const spHit = (C, t, i = 0) => { const r = moveResult(t); if (r) return r.hit !== false; return tv(C, "res") === 0 || i > 0; };
const spChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .58 });
const spOver = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * 1.08 });

// the soul wisp: a small flame-shaped teal glow with a tail along its path (drawn, no particles spawned inside draw)
function spWispAt(c, x, y, r, a, rgb = SP_SOUL, tx = 0, ty = 1) {
  glow(c, x, y, r * 3.2, rgb, .45 * a); glow(c, x, y, r * 1.5, rgb, .9 * a); glow(c, x, y, r * .7, SP_WHITE, a);
  const L = Math.hypot(tx, ty) || 1, ux = tx / L, uy = ty / L; c.fillStyle = `rgba(${rgb},${.55 * a})`; c.beginPath();
  c.moveTo(x - uy * r, y + ux * r); c.quadraticCurveTo(x + ux * r * 2.6, y + uy * r * 2.6, x + ux * r * 4.2, y + uy * r * 4.2); c.quadraticCurveTo(x + ux * r * 2.6, y + uy * r * 2.6, x + uy * r, y - ux * r); c.closePath(); c.fill();
}
// the soul rises out of the body: outline glow, a wisp lifts from the chest to above the head and hangs there
async function spSoulOut(C, a, { ms = tv(C, "out"), rgb = SP_SOUL, quiet = false } = {}) {
  if (!quiet) { sfx("Saint5", .2); sfx("Absorb2", .18); }
  flashActor(a, "#c8fff4", ms + 120).catch(() => {}); squash(a, .98, 1.03, ms * .5).then(() => squash(a, 1, 1, ms * .5)).catch(() => {});
  const A = spChest(a), B = spOver(a), r = 9 * a.s;
  addP("hit", { x: A.x, y: A.y, life: ms, draw: (c, p, u) => { const g = EASE.outCubic(u), x = A.x + Math.sin(u * 9) * 5 * a.s * (1 - u), y = lerp(A.y, B.y, g);
    glow(c, A.x, A.y, 34 * a.s, rgb, .5 * (1 - u)); spWispAt(c, x, y, r * (.6 + .4 * g), Math.min(1, u * 3), rgb, 0, 1); } });
  for (let i = 0; i < 6; i++) addP("hit", { x: A.x + rnd(-16, 16) * a.s, y: A.y + rnd(-10, 10) * a.s, vx: rnd(-.3, .3), vy: rnd(-1.6, -.8), life: rnd(ms * .7, ms * 1.3), draw: (c, p, u) => glow(c, p.x, p.y, 6 * a.s, rgb, .8 * (1 - u)) });
  await wait(ms);
  return B;
}
// the wisp flies from a point to a target point along an arc, tail trailing behind
function spFly(from, to, ms, { rgb = SP_SOUL, arc = 60, r = 9, delay = 0 } = {}) {
  const mid = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - arc };
  const at = (u) => ({ x: (1 - u) * (1 - u) * from.x + 2 * (1 - u) * u * mid.x + u * u * to.x, y: (1 - u) * (1 - u) * from.y + 2 * (1 - u) * u * mid.y + u * u * to.y });
  addP("hit", { x: from.x, y: from.y, life: ms + delay, draw: (c, p, t) => { const ms0 = t * (ms + delay) - delay; if (ms0 < 0) { spWispAt(c, from.x, from.y, r, 1, rgb, 0, 1); return; }
    const u = EASE.sine(Math.min(1, ms0 / ms)), q = at(u), b = at(Math.max(0, u - .08));
    for (let k = 1; k <= 5; k++) { const z = at(Math.max(0, u - k * .035)); glow(c, z.x, z.y, r * (1.4 - k * .2), rgb, .35 * (1 - k / 6)); }
    spWispAt(c, q.x, q.y, r, 1, rgb, b.x - q.x, b.y - q.y); } });
  return wait(ms + delay);
}
// the wisp sinks into the target: a soft teal bloom and a ring
function spLand(t, { rgb = SP_SOUL, big = 1 } = {}) {
  const c0 = spChest(t); bloom(c0, 60 * t.s * big, rgb, 420); ring(feet(t), { rgb, r1: 110 * big, ms: 480, s: t.s, w: 4 });
  twinkles(c0, { n: 6, r: 50 * t.s, rgb });
}
// statuses: the game shows the icon; the animation gives each one its own small cue (same set as the HFA / Esper moves)
async function spStatus(t, st) { statusBeat(t);
  if (st === "Shaken") { sfx("down1", .3); flashActor(t, "#8fb4ff", 420).catch(() => {}); await bbShiver(t, 480); }
  else if (st === "Dazed") { sfx("Paralyze1", .3); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); await wait(500); }
  else if (st === "Slow") { sfx("down1", .3); flashActor(t, "#9aa6c0", 520).catch(() => {}); await squash(t, 1.06, .9, 220); await squash(t, 1, 1, 260); }
  else if (st === "Weak") { sfx("Darkness1", .25); flashActor(t, "#d8c8a8", 520).catch(() => {}); await lean(t, -10 * t.baseFlip, 220); await lean(t, 0, 260); }
  else if (st === "Enraged") { sfx("Fire2", .3); flashActor(t, "#ff6a4a", 520).catch(() => {}); await spVein(t); }
}
// the anger mark: four short red arcs snapping open above the head (a symbol, not text)
function spVein(t, ms = 620) { const p0 = { x: OX(t) + face(t) * wid(t) * .22, y: OY(t) - hgt(t) * .98 }, R = 15 * t.s;
  addP("hit", { x: p0.x, y: p0.y, life: ms, draw: (c, p, u) => { const k = u < .25 ? EASE.outBack(u / .25) : 1, a = u > .7 ? (1 - u) / .3 : 1; c.lineWidth = 4 * t.s; c.lineCap = "round"; c.strokeStyle = `rgba(${SP_RED},${a})`;
    glow(c, p.x, p.y, R * 2.2, SP_RED, .4 * a);
    for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2 + Math.PI / 4, cx = p.x + Math.cos(an) * R * 1.05 * k, cy = p.y + Math.sin(an) * R * 1.05 * k; c.beginPath(); c.arc(cx, cy, R * .62 * k, an + Math.PI * .65, an + Math.PI * 1.35); c.stroke(); } } });
  return wait(ms * .7);
}
const spMiss = async (t) => { sfx("Evasion1", .3); if (TF_PAGE) gameNum(t, 0, { kind: "miss" }); lean(t, 6 * t.baseFlip, 120).then(() => lean(t, 0, 160)).catch(() => {}); await wait(200); };
const SP_TUNE_OUT = () => T("out", "Soul rises out of Blanche (ms)", 420, 200, 900, 10);
const SP_TUNE_FLY = () => T("fly", "Wisp flight (ms)", 380, 180, 800, 10);

// ───────── Aura: 5 × T MP · Scene · each target treats its Magic Defense as 12
// arcane-blue rune veil: rings of rune ticks rise around the body and close over it like a dome
function spVeil(t, ms, hold) { const F = feet(t), R = wid(t) * .62, H = hgt(t) * 1.12, L = ms + hold;
  addP("hit", { x: F.x, y: F.y, life: L, draw: (c, p, u) => { const tt = u * L, g = EASE.outCubic(Math.min(1, tt / ms)), a = tt > L - 260 ? (L - tt) / 260 : 1;
    for (let k = 0; k < 4; k++) { const y = p.y - H * (.12 + .26 * k) * g, rr = R * (1 - .16 * k), rot = tt / 600 * (k % 2 ? -1 : 1) + k;
      c.strokeStyle = `rgba(${SP_BLUE},${.55 * a})`; c.lineWidth = 2; c.beginPath(); c.ellipse(p.x, y, rr, rr * .28, 0, 0, Math.PI * 2); c.stroke();
      for (let j = 0; j < 10; j++) { const an = rot + j * Math.PI / 5, x = p.x + Math.cos(an) * rr, yy = y + Math.sin(an) * rr * .28, fr = Math.sin(an) > 0 ? 1 : .35;
        c.fillStyle = `rgba(200,225,255,${.9 * a * fr})`; c.fillRect(x - 2, yy - 5, 4, j % 3 ? 7 : 10); } }
    const gl = c.createLinearGradient(0, p.y - H * g, 0, p.y); gl.addColorStop(0, `rgba(${SP_BLUE},0)`); gl.addColorStop(1, `rgba(${SP_BLUE},${.18 * a})`);
    c.fillStyle = gl; c.beginPath(); c.ellipse(p.x, p.y - H * .5 * g, R, H * .55 * g, 0, 0, Math.PI * 2); c.fill(); } });
}
def("sp_aura", { status: "approved", who: "blanche", boss: "spi", side: "ally", foes: 1, name: "Aura", icon: "ic_aura", tag: "Spell · 5 × T MP · Scene · each target's Magic Defense counts as 12",
  intro: "Blanche's outline glows teal and her soul rises out of her chest as a small wisp. It splits to every target, and around each one a blue veil of turning runes rises from the feet and closes over them: a guard against spells.",
  rules: "Up to three targets (the slider). The ◆ beat is where the veil closes on the first target (the game adds the MDEF 12 status there). The veil fades after the hold; the status icon stays.",
  tune: [T("n", "Targets", 2, 1, 3, 1), SP_TUNE_OUT(), SP_TUNE_FLY(), T("veil", "Veil rises (ms)", 520, 250, 1000, 10), T("hold", "Hold after (ms)", 500, 150, 1200, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche as a wisp", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Split", note: "the wisp splits and flies to each target", run: async (C) => { const L = spAllies(C); sfx("Magic1", .25);
      L.forEach((t, i) => spFly(C.from, spChest(t), tv(C, "fly"), { delay: i * 70, arc: 70 + i * 20 })); await wait(tv(C, "fly") + (L.length - 1) * 70); } },
    { name: "Rune veil", gate: true, note: "a blue rune veil rises round each target and closes", run: async (C) => { const L = spAllies(C);
      markGate(); sfx("Magic3", .3); sfx("Saint2", .2);
      for (const [i, t] of L.entries()) { if (i) await wait(60); spLand(t, { rgb: SP_BLUE, big: .8 }); spVeil(t, tv(C, "veil"), tv(C, "hold")); flashActor(t, "#a8c4ff", 320).catch(() => {}); }
      await wait(tv(C, "veil")); sfx("BattleCursor_2", .25); await wait(tv(C, "hold")); } },
  ] });

// ───────── Barrier: 5 × T MP · Scene · each target's Defense counts as 12
// a pale solid ward: a tall hexagon plate stands up in front of the target (toward the foes), rings once when it sets
function spPlate(t, ms, hold) { const c0 = center(t), x = OX(t) + face(t) * wid(t) * .55, W = wid(t) * .34, H = hgt(t) * .52, L = ms + hold;
  addP("hit", { x, y: c0.y, life: L, draw: (c, p, u) => { const tt = u * L, g = EASE.outBack(Math.min(1, tt / ms)), a = tt > L - 260 ? (L - tt) / 260 : 1, h = H * g;
    const pts = [[0, -h], [W, -h * .5], [W, h * .5], [0, h], [-W, h * .5], [-W, -h * .5]].map(([dx, dy]) => [p.x + dx * .45, p.y + dy]);
    c.beginPath(); pts.forEach(([X, Y], i) => (i ? c.lineTo(X, Y) : c.moveTo(X, Y))); c.closePath();
    c.fillStyle = `rgba(${SP_PALE},${.32 * a})`; c.fill(); c.lineWidth = 4; c.strokeStyle = `rgba(${SP_PALE},${.95 * a})`; c.stroke();
    c.lineWidth = 1.5; c.strokeStyle = `rgba(255,255,255,${.7 * a})`; c.beginPath(); c.moveTo(p.x, p.y - h * .8); c.lineTo(p.x, p.y + h * .8); c.stroke();
    const sh = tt > ms ? Math.max(0, 1 - (tt - ms) / 300) : 0; if (sh > 0) glow(c, p.x, p.y - h * .2, W * 1.4, "255,255,255", .8 * sh); } });
}
def("sp_barrier", { status: "approved", who: "blanche", boss: "spi", side: "ally", foes: 1, name: "Barrier", icon: "ic_barrier", tag: "Spell · 5 × T MP · Scene · each target's Defense counts as 12",
  intro: "Blanche's soul rises as a wisp and flies to each target. There it unfolds into a pale, solid hexagon plate standing between the target and the foes. It sets with a clear ring and a flash, then fades to a faint outline.",
  rules: "Up to three targets (the slider). The ◆ beat is where the plate sets on the first target (the game adds the DEF 12 status there). Aura is the blue rune veil round the body; Barrier is the pale plate in front of it.",
  tune: [T("n", "Targets", 2, 1, 3, 1), SP_TUNE_OUT(), SP_TUNE_FLY(), T("plate", "Plate stands up (ms)", 320, 150, 700, 10), T("hold", "Hold after (ms)", 520, 150, 1200, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche as a wisp", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Split", note: "the wisp flies to each target", run: async (C) => { const L = spAllies(C); sfx("Magic1", .25);
      L.forEach((t, i) => spFly(C.from, { x: OX(t) + face(t) * wid(t) * .55, y: center(t).y }, tv(C, "fly"), { delay: i * 70, arc: 70 + i * 20, rgb: SP_PALE })); await wait(tv(C, "fly") + (L.length - 1) * 70); } },
    { name: "Plate", gate: true, note: "a pale hexagon plate stands up in front of each target and rings", run: async (C) => { const L = spAllies(C);
      markGate(); sfx("Reflection", .32);
      for (const [i, t] of L.entries()) { if (i) await wait(60); spPlate(t, tv(C, "plate"), tv(C, "hold")); flashActor(t, "#fff2d0", 260).catch(() => {}); }
      await wait(tv(C, "plate")); sfx("Bell3", .22); for (const t of L) sparks({ x: OX(t) + face(t) * wid(t) * .55, y: center(t).y - hgt(t) * .15 }, 8, SP_PALE, .6); await wait(tv(C, "hold")); } },
  ] });

// ───────── Reinforce: 5 × T MP · Scene · each target is immune to the chosen status
// a teal soul-knot ties round the chest, then the chosen status gets its own small "kept out" cue
const SP_REIN = ["Dazed", "Shaken", "Slow", "Weak"];
async function spKeptOut(t, st) { const c0 = spChest(t), hp = { x: OX(t), y: OY(t) - hgt(t) * 1.02 };
  if (st === "Dazed") { sfx("Bell3", .2); for (let i = 0; i < 3; i++) { const an = i * 2.1; addP("hit", { x: hp.x, y: hp.y, life: 640, draw: (c, p, u) => { const r = (24 + 70 * EASE.outCubic(u)) * t.s; glow(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .3, 11, "255,226,120", 1 - u); } }); } }
  else if (st === "Shaken") { sfx("Saint1", .2); for (let i = 0; i < 3; i++) ring(c0, { rgb: "143,180,255", r0: 120 - i * 20, r1: 14, ms: 420 + i * 60, sy: .9, layer: "hit", w: 3, s: t.s }); }
  else if (st === "Slow") { sfx("Up1", .25); for (let i = 0; i < 8; i++) addP("hit", { x: OX(t) + rnd(-26, 26) * t.s, y: OY(t) - hgt(t) * rnd(.1, .5), vx: 0, vy: rnd(-2.2, -1.2), life: rnd(450, 700), draw: (c, p, u) => { c.fillStyle = `rgba(190,200,225,${1 - u})`; c.fillRect(p.x - 3, p.y - 3, 6, 6); } }); }
  else { sfx("Up2", .25); sparks(c0, 12, "255,210,130", .7); bloom(c0, 50 * t.s, "255,210,130", 380); }
  await wait(360);
}
function spKnot(t, ms, hold) { const c0 = spChest(t), R = wid(t) * .55, L = ms + hold;
  addP("hit", { x: c0.x, y: c0.y, life: L, draw: (c, p, u) => { const tt = u * L, g = EASE.outCubic(Math.min(1, tt / ms)), a = tt > L - 240 ? (L - tt) / 240 : 1;
    c.lineCap = "round"; for (const [w, col, al] of [[9, SP_SOUL, .3], [3, SP_SOUL, .9], [1.4, "255,255,255", .9]]) { c.lineWidth = w; c.strokeStyle = `rgba(${col},${al * a})`;
      c.beginPath(); c.ellipse(p.x, p.y, R * (1.6 - .6 * g), R * .34 * (1.6 - .6 * g), -.18, 0, Math.PI * 2 * g); c.stroke();
      c.beginPath(); c.ellipse(p.x, p.y - 6, R * (1.5 - .55 * g), R * .3 * (1.5 - .55 * g), .22, Math.PI, Math.PI + Math.PI * 2 * g); c.stroke(); }
    if (tt > ms) glow(c, p.x, p.y, 26 * t.s, SP_SOUL, .8 * a); } });
}
def("sp_reinforce", { status: "approved", who: "blanche", boss: "spi", side: "ally", foes: 1, name: "Reinforce", icon: "ic_reinforce", tag: "Spell · 5 × T MP · Scene · each target is immune to the chosen status",
  intro: "Blanche's soul rises and flies to each target. Two teal threads loop round the target's chest and pull tight into a knot. Then the chosen status gets a small cue that shows it being kept out: Dazed stars fly away, Shaken ripples calm down, Slow weights float off, Weak becomes a warm spark.",
  rules: "Up to three targets (the slider), one status for all of them (the switch). The ◆ beat is where the knot ties on the first target (the game adds the immunity there).",
  tune: [TO("opt", "Status kept out", SP_REIN, 0), T("n", "Targets", 2, 1, 3, 1), SP_TUNE_OUT(), SP_TUNE_FLY(), T("knot", "Knot ties (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 380, 100, 1000, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche as a wisp", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Split", note: "the wisp flies to each target", run: async (C) => { const L = spAllies(C); sfx("Magic1", .25);
      L.forEach((t, i) => spFly(C.from, spChest(t), tv(C, "fly"), { delay: i * 70, arc: 70 + i * 20 })); await wait(tv(C, "fly") + (L.length - 1) * 70); } },
    { name: "Soul-knot", gate: true, note: "teal threads loop round each chest and tie", run: async (C) => { const L = spAllies(C);
      sfx("Twine", .3); for (const [i, t] of L.entries()) { if (i) await wait(50); spKnot(t, tv(C, "knot"), tv(C, "hold") + 360); }
      await wait(tv(C, "knot")); markGate(); sfx("Saint3", .25); for (const t of L) { spLand(t, { big: .7 }); flashActor(t, "#c8fff4", 300).catch(() => {}); } await wait(120); } },
    { name: "Kept out", note: "the chosen status's own small cue on each target", run: async (C) => { const st = spOpt(C, "opt", SP_REIN), L = spAllies(C);
      L.forEach((t, i) => { (async () => { await wait(i * 70); await spKeptOut(t, st); })().catch(() => {}); }); await wait(360 + (L.length - 1) * 70 + tv(C, "hold")); } },
  ] });

// ───────── Awaken: 20 MP · Scene · one Attribute counts one die size higher
const SP_ATTR = ["Dexterity", "Insight", "Might", "Willpower"], SP_ATTR_RGB = ["120,230,140", "110,190,255", "255,140,80", "190,140,255"];
def("sp_awaken", { status: "approved", who: "blanche", boss: "spi", side: "ally", foes: 1, name: "Awaken", icon: "ic_awaken", tag: "Spell · 20 MP · Scene · one Attribute counts as one die size higher",
  intro: "Blanche's soul rises and sinks into the ally's chest. A column of light in the chosen Attribute's colour climbs up through them, and that Attribute gets its own small cue: green wind at the feet for Dexterity, a blue glint at the eyes for Insight, an orange flare and a flex for Might, a violet ring at the heart for Willpower.",
  rules: "The ◆ beat is where the column peaks (the game adds the Attribute status there).",
  tune: [TO("opt", "Attribute", SP_ATTR, 2), SP_TUNE_OUT(), SP_TUNE_FLY(), T("rise", "Column climbs (ms)", 520, 250, 1000, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche as a wisp", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Into the ally", note: "the wisp sinks into the ally's chest", run: async (C) => { const t = spAllies(C)[0]; sfx("Magic1", .25); await spFly(C.from, spChest(t), tv(C, "fly")); spLand(t); sfx("Absorb2", .22); } },
    { name: "Awaken", gate: true, note: "a column in the Attribute's colour climbs through the ally, then its own cue", run: async (C) => { const t = spAllies(C)[0], st = spOpt(C, "opt", SP_ATTR), k = SP_ATTR.indexOf(st), rgb = SP_ATTR_RGB[k], R = tv(C, "rise"), F = feet(t), H = hgt(t) * 1.25, W = wid(t) * .5;
      sfx("Up3", .3); flashActor(t, "#" + rgb.split(",").map((x) => (+x).toString(16).padStart(2, "0")).join(""), R + 200).catch(() => {});
      addP("hit", { x: F.x, y: F.y, life: R + 420, draw: (c, p, u) => { const tt = u * (R + 420), g = EASE.outCubic(Math.min(1, tt / R)), a = tt > R ? 1 - (tt - R) / 420 : 1, top = p.y - H * g;
        const gl = c.createLinearGradient(0, top, 0, p.y); gl.addColorStop(0, `rgba(${rgb},0)`); gl.addColorStop(.3, `rgba(${rgb},${.4 * a})`); gl.addColorStop(1, `rgba(255,255,255,${.5 * a})`);
        c.fillStyle = gl; c.fillRect(p.x - W * (1 - .3 * g), top, W * 2 * (1 - .3 * g), p.y - top); glow(c, p.x, top, W * .8, rgb, .9 * a); } });
      for (let i = 0; i < 10; i++) addP("hit", { x: F.x + rnd(-W, W), y: F.y - rnd(0, 20), vx: 0, vy: rnd(-3.2, -1.8), life: rnd(R * .8, R * 1.3), draw: (c, p, u) => glow(c, p.x, p.y, 7 * t.s, rgb, 1 - u) });
      await wait(R); markGate(); sfx("Saint4", .25); squash(t, .95, 1.06, 120).then(() => squash(t, 1, 1, 200)).catch(() => {});
      const c0 = spChest(t);
      if (st === "Dexterity") { windWisps(feet(t), { n: 12, r: 120 * t.s, rgb, ms: 520 }); sfx("Wind2", .25); }
      else if (st === "Insight") { const e = { x: OX(t) + face(t) * wid(t) * .08, y: OY(t) - hgt(t) * .84 }; bloom(e, 34 * t.s, rgb, 420); sparks(e, 8, rgb, .5); sfx("Flash2", .22); }
      else if (st === "Might") { bloom(c0, 70 * t.s, rgb, 420); sparks(c0, 14, rgb, .9); sfx("SE_BTL_HitBlowM", .22); await squash(t, 1.08, .94, 120); squash(t, 1, 1, 180).catch(() => {}); }
      else { ring(c0, { rgb, r0: 10, r1: 90, ms: 520, sy: .9, layer: "hit", w: 4, s: t.s }); ring(c0, { rgb: "255,255,255", r0: 6, r1: 60, ms: 420, sy: .9, layer: "hit", w: 2, s: t.s }); sfx("Saint2", .22); }
      await wait(tv(C, "hold")); } },
  ] });

// a feather: a slim leaf of light with its quill; ang = the direction it points (radians)
function spFeather(c, x, y, len, ang, a, rgb = SP_PALE) { const w = len * .22, dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx, tx = x + dx * len, ty = y + dy * len;
  c.fillStyle = `rgba(${rgb},${a})`; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + dx * len * .45 + nx * w, y + dy * len * .45 + ny * w, tx, ty); c.quadraticCurveTo(x + dx * len * .55 - nx * w * .8, y + dy * len * .55 - ny * w * .8, x, y); c.fill();
  c.strokeStyle = `rgba(255,255,255,${a * .9})`; c.lineWidth = Math.max(1, len * .03); c.beginPath(); c.moveTo(x, y); c.lineTo(tx - dx * len * .1, ty - dy * len * .1); c.stroke(); }
// one wing: a fan of feathers from the shoulder; side -1 / 1, open 0-1 (folded → spread), wrap 0-1 (folds forward round the ally)
function spWing(c, sh, side, R, open, wrap, a) { const n = 7;
  for (let i = 0; i < n; i++) { const v = i / (n - 1), base = -Math.PI / 2 + side * (.25 + v * 1.25) * open, ang = lerp(base, Math.PI / 2 - side * .4, wrap * (.35 + v * .5)), len = R * (.55 + .45 * Math.sin(v * Math.PI * .9 + .3));
    glow(c, sh.x + Math.cos(ang) * len * .5, sh.y + Math.sin(ang) * len * .5, len * .35, SP_GOLD, .18 * a); spFeather(c, sh.x, sh.y, len, ang, a * (.75 + .25 * v)); } }
// ───────── Mercy: 20 MP · Scene · the next blow that would drop the target to 0 HP leaves them at 1 HP
def("sp_mercy", { status: "approved", who: "blanche", boss: "spi", side: "ally", foes: 1, name: "Mercy", icon: "ic_mercy", tag: "Spell · 20 MP · Scene · the next blow that would drop the target to 0 HP leaves 1 HP",
  intro: "Blanche's soul rises and drifts to the ally. Behind the ally two angelic wings of white-gold feathers unfold, glow, then fold forward round them like an embrace and burst into loose feathers. The feathers rock slowly down around the ally, a quiet promise that it will hold once.",
  rules: "The ◆ beat is where the wings close round the ally (the game adds the Mercy status there). The sinking feathers are the hold; the status icon carries it after that.",
  tune: [SP_TUNE_OUT(), SP_TUNE_FLY(), T("spread", "Wings unfold (ms)", 460, 200, 1000, 10), T("fold", "Wings fold round (ms)", 320, 150, 700, 10), T("wing", "Wing size (%)", 125, 60, 180, 5), T("hold", "Feathers sink (ms)", 1000, 300, 2000, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche as a wisp", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Drift", note: "the wisp drifts to the ally, slower and softer", run: async (C) => { const t = spAllies(C)[0]; sfx("Magic1", .2); await spFly(C.from, spChest(t), tv(C, "fly") * 1.25, { arc: 40, rgb: SP_PALE }); } },
    { name: "Wings", gate: true, note: "angelic wings unfold behind the ally, then fold round them and burst into feathers", run: async (C) => { const t = spAllies(C)[0], O = tv(C, "spread"), F = tv(C, "fold"), Tot = O + F + 260, R = hgt(t) * .62 * tv(C, "wing") / 100;
      const sh = { x: OX(t), y: OY(t) - (t.lift || 0) - hgt(t) * .68 };
      sfx("Heal1", .28); sfx("Wind1", .18);
      addP("field", { x: sh.x, y: sh.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, open = EASE.outBack(Math.min(1, ms / O)), wrap = ms > O ? EASE.quad(Math.min(1, (ms - O) / F)) : 0, fade = ms > O + F ? 1 - (ms - O - F) / 260 : 1;
        glow(c, p.x, p.y + R * .2, R * 1.1, SP_GOLD, .22 * fade); spWing(c, p, -1, R, open, wrap, .95 * fade); spWing(c, p, 1, R, open, wrap, .95 * fade); } });
      await wait(O); sfx("Saint1", .22); await wait(F);
      markGate(); const h = bbFx("aeg_featherburst", spChest(t), t, .9); tfStopAfter(h, tv(C, "hold") + 400, 400);
      flashActor(t, "#fff4dc", 420).catch(() => {}); bloom(spChest(t), 70 * t.s, SP_GOLD, 460); sfx("Bell3", .22); sfx("Saint3", .2); } },
    { name: "Promise", note: "loose feathers rock slowly down around the ally", run: async (C) => { const t = spAllies(C)[0], c0 = spChest(t), H = tv(C, "hold");
      for (let i = 0; i < 6; i++) { const x0 = c0.x + rnd(-.7, .7) * wid(t), y0 = c0.y - rnd(.1, .5) * hgt(t), sw = rnd(.6, 1.2);
        addP("hit", { x: x0, y: y0, life: H * rnd(.75, 1), draw: (c, p, u) => { const a = Math.sin(Math.min(1, u * 1.2) * Math.PI), x = p.x + Math.sin(u * 9 * sw) * 14 * t.s, y = p.y + u * hgt(t) * .55;
          glow(c, x, y, 10 * t.s, SP_GOLD, .35 * a); spFeather(c, x, y, 16 * t.s, Math.PI / 2 + Math.sin(u * 9 * sw) * .7, .9 * a); } }); }
      await wait(H); } },
  ] });

// ───────── Soul Weapon: 10 MP · Scene · the creature's equipped weapons deal Light damage
def("sp_soulweapon", { status: "approved", who: "blanche", boss: "spi", side: "ally", foes: 1, name: "Soul Weapon", icon: "ic_soul-weapon", tag: "Spell · 10 MP · Scene · the creature's weapons deal Light damage",
  intro: "Blanche's soul rises and flies straight into the ally's weapon hand. A white-gold shine runs up the weapon's edge, it flares once with light, and a few light motes keep rising from it.",
  rules: "The ◆ beat is the flare (the game adds the Light-weapon status there).",
  tune: [SP_TUNE_OUT(), SP_TUNE_FLY(), T("edge", "Shine runs up the edge (ms)", 380, 150, 800, 10), T("hold", "Hold after (ms)", 520, 150, 1200, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche as a wisp", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Into the weapon", note: "the wisp flies into the weapon hand", run: async (C) => { const t = spAllies(C)[0]; sfx("Magic1", .25); await spFly(C.from, hand(t), tv(C, "fly"), { arc: 50 }); } },
    { name: "Flare", gate: true, note: "a white-gold shine runs up the edge; the weapon flares with light", run: async (C) => { const t = spAllies(C)[0];
      sfx("Absorb2", .22); edgeGlint(t, { ms: tv(C, "edge"), rgb: SP_GOLD }); await wait(tv(C, "edge"));
      markGate(); const tip = weaponTip(t); sfx("Saint3", .3); sfx("Flash1", .18); bloom(tip, 60 * t.s, SP_GOLD, 420); sparks(tip, 12, SP_PALE, .7); flashActor(t, "#fff4d0", 300).catch(() => {});
      ring(tip, { rgb: SP_GOLD, r0: 6, r1: 80, ms: 420, sy: 1, layer: "hit", w: 3, s: t.s });
      const H = tv(C, "hold"); for (let i = 0; i < 8; i++) addP("hit", { x: lerp(hand(t).x, tip.x, rnd(0, 1)), y: lerp(hand(t).y, tip.y, rnd(0, 1)), vx: rnd(-.2, .2), vy: rnd(-1.2, -.6), life: rnd(H * .6, H), draw: (c, p, u) => glow(c, p.x, p.y, 6 * t.s, SP_GOLD, 1 - u) });
      await wait(H); } },
  ] });

// ───────── Lux: 10 × T MP · HR + 15 Light · Opportunity: Dazed
def("sp_lux", { status: "approved", who: "blanche", boss: "spi", foes: 3, name: "Lux", icon: "ic_lux", tag: "Spell · 10 × T MP · HR + 15 Light · Opportunity: Dazed",
  intro: "Blanche's soul rises above her and swells into a bright orb of light. It fires a barrage of soul rays, three thin white-gold beams to each target, which burst in light on contact. With the Opportunity, every target that was hit then gets the Dazed cue (stars).",
  rules: "Up to three targets. The ◆ beat is the first ray landing (where the game shows the Light damage). Hit or resisted is the game's Magic Check; on the page the result switch decides the first target.",
  tune: [T("n", "Targets", 3, 1, 3, 1), TO("res", "Result (first target)", ["Hit", "Resisted"], 0), TO("opp", "Opportunity: Dazed", ["No", "Yes"], 0), SP_TUNE_OUT(), T("charge", "Orb swells (ms)", 420, 200, 900, 10),
    T("ray", "Ray flight (ms)", 140, 60, 300, 10), T("gap", "Gap between rays (ms)", 90, 30, 200, 10), T("hold", "Hold after (ms)", 380, 100, 1000, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises above Blanche", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Orb", note: "the wisp swells into a bright orb", run: async (C) => { const a = SPI(), P = C.from, K = tv(C, "charge"); sfx("Saint2", .28);
      const h = bbFx("light_solar_charge", { x: P.x, y: P.y + hgt(a) * .25 }, a, .55, { rate: 1733 / Math.max(300, K + 400) }); tfStopAfter(h, K + 3 * tv(C, "gap") + tv(C, "ray") + 200, 200);
      addP("hit", { x: P.x, y: P.y, life: K + 3 * tv(C, "gap") + tv(C, "ray") + 160, draw: (c, p, u) => { const g = Math.min(1, u * 2); glow(c, p.x, p.y, 40 * a.s * g, SP_GOLD, .8); glow(c, p.x, p.y, 16 * a.s * g, "255,255,255", 1); } });
      await wait(K); } },
    { name: "Soul rays", gate: true, note: "three rays to each target; light bursts on contact", run: async (C) => { const L = spFoes(C), P = C.from, R = tv(C, "ray"), G = tv(C, "gap"); C.hit = L.map((t, i) => spHit(C, t, i));
      for (let k = 0; k < 3; k++) {
        L.forEach((t, i) => { const to = { x: OX(t) + rnd(-12, 12) * t.s, y: OY(t) - hgt(t) * rnd(.35, .7) };
          addP("hit", { x: P.x, y: P.y, life: R + 140, draw: (c, p, u) => { const ms = u * (R + 140), g = Math.min(1, ms / R), f = ms > R ? 1 - (ms - R) / 140 : 1, x0 = lerp(P.x, to.x, Math.max(0, g - .35)), y0 = lerp(P.y, to.y, Math.max(0, g - .35)), x1 = lerp(P.x, to.x, g), y1 = lerp(P.y, to.y, g);
            c.lineCap = "round"; c.strokeStyle = `rgba(${SP_GOLD},${.5 * f})`; c.lineWidth = 9; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.strokeStyle = `rgba(255,255,255,${f})`; c.lineWidth = 3; c.stroke(); } });
          (async () => { await wait(R); if (!C.hit[i]) { if (k === 2) await spMiss(t); return; } if (k === 0 && i === 0) markGate();
            clip("097_light_one_2", to, { scale: t.s * (k === 2 ? .8 : .5) }); bloom(to, 40 * t.s, SP_GOLD, 260); hitReact(t, k === 2 ? "normal" : "light"); flashActor(t, "#fff6d0", 180).catch(() => {});
            if (k === 2 && TF_PAGE) gameNum(t, 21, { element: "light" }); })().catch(() => {}); });
        sfx(k === 2 ? "Saint3" : "Flash1", k === 2 ? .3 : .2); await wait(G); }
      await wait(R + 260); } },
    { name: "Dazed (Opportunity)", note: "every target hit gets the Dazed cue", run: async (C) => { if (!spOpp(C)) { await wait(tv(C, "hold")); return; } const L = spFoes(C);
      L.forEach((t, i) => { if (C.hit[i]) spStatus(t, "Dazed").catch(() => {}); }); await wait(500 + tv(C, "hold")); } },
  ] });

// ───────── Torpor: 5 × T MP · Slow or Weak on each target hit
const SP_TORP = ["Slow", "Weak"];
def("sp_torpor", { status: "approved", who: "blanche", boss: "spi", foes: 3, name: "Torpor", icon: "ic_torpor", tag: "Spell · 5 × T MP · Slow or Weak on each target hit",
  intro: "Blanche's soul rises, then dives into the ground. A grey-teal mist creeps out along the floor to each target and settles on them heavily; their own soul light is pressed down out of them in sinking motes. Each target hit then gets the Slow cue (it sags) or the Weak cue (it slumps).",
  rules: "Up to three targets, one status for all (the switch). The ◆ beat is the mist settling on the first target (the game rolls and applies the status there).",
  tune: [TO("opt", "Status", SP_TORP, 0), T("n", "Targets", 3, 1, 3, 1), TO("res", "Result (first target)", ["Hit", "Resisted"], 0), SP_TUNE_OUT(), T("creep", "Mist creeps out (ms)", 520, 250, 1000, 10), T("press", "Mist presses down (ms)", 480, 200, 1000, 10)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Dive", note: "the wisp dives into the ground; grey mist creeps out to each target", run: async (C) => { const a = SPI(), F = feet(a), L = spFoes(C), K = tv(C, "creep"); sfx("Wind4", .22);
      await spFly(C.from, F, 220, { arc: 10 }); ring(F, { rgb: SP_SOUL, r1: 90, ms: 420, s: a.s, w: 3 }); sfx("Darkness2", .2);
      for (const t of L) { const T0 = feet(t); for (let i = 0; i < 7; i++) addP("field", { x: F.x, y: F.y, life: K + 120, draw: (c, p, u) => { const g = EASE.sine(Math.min(1, u * (K + 120) / K)), x = lerp(F.x, T0.x, g) + Math.sin(u * 8 + i) * 18, y = lerp(F.y, T0.y, g) + (i - 3) * 4;
        glow(c, x, y, 34 * tokenScaleAt(y), "150,175,180", .35 * Math.sin(Math.min(1, u * 1.2) * Math.PI) + .1); } }); }
      await wait(K); } },
    { name: "Smother", gate: true, note: "the mist settles; soul motes are pressed down out of each target", run: async (C) => { const L = spFoes(C), P = tv(C, "press"); C.hit = L.map((t, i) => spHit(C, t, i));
      markGate(); sfx("Down2", .28);
      L.forEach((t, i) => { const F = feet(t), H = hgt(t);
        addP("hit", { x: F.x, y: F.y, life: P + 300, draw: (c, p, u) => { const a = Math.sin(u * Math.PI); for (let k = 0; k < 3; k++) glow(c, p.x + (k - 1) * wid(t) * .35, p.y - H * (.15 + .25 * k) * (1 - u * .5), H * .3, "150,175,180", .3 * a); } });
        if (!C.hit[i]) return;
        for (let k = 0; k < 10; k++) addP("hit", { x: OX(t) + rnd(-20, 20) * t.s, y: OY(t) - H * rnd(.5, .9), vx: 0, vy: rnd(.8, 1.6), life: rnd(P * .6, P), draw: (c, p, u) => glow(c, p.x, p.y, 6 * t.s, SP_SOUL, 1 - u) });
        squash(t, 1.04, .94, P * .6).then(() => squash(t, 1, 1, 200)).catch(() => {}); });
      await wait(P * .7); } },
    { name: "Status", note: "Slow (it sags) or Weak (it slumps) on each target hit; a resisted target shakes it off", run: async (C) => { const st = spOpt(C, "opt", SP_TORP), L = spFoes(C);
      L.forEach((t, i) => { (C.hit[i] ? spStatus(t, st) : spMiss(t)).catch(() => {}); }); await wait(700); } },
  ] });

// ───────── Hallucination: 5 × T MP · Dazed or Shaken on each target hit
const SP_HALL = ["Dazed", "Shaken"];
def("sp_hallucination", { status: "approved", who: "blanche", boss: "spi", foes: 3, name: "Hallucination", icon: "ic_hallucination", tag: "Spell · 5 × T MP · Dazed or Shaken on each target hit",
  intro: "Blanche's soul rises and scatters into a drifting violet-teal haze over the foes. Inside it, pale ghost-eyes open and wink around each target's head while the screen edge dims. Each target hit then gets the Dazed cue (stars) or the Shaken cue (a cold shiver).",
  rules: "Up to three targets, one status for all (the switch). The ◆ beat is where the eyes open (the game rolls and applies the status there).",
  tune: [TO("opt", "Status", SP_HALL, 0), T("n", "Targets", 3, 1, 3, 1), TO("res", "Result (first target)", ["Hit", "Resisted"], 0), SP_TUNE_OUT(), SP_TUNE_FLY(), T("haze", "Eyes watch (ms)", 640, 300, 1200, 10)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche", run: async (C) => { C.from = await spSoulOut(C, SPI(), { rgb: "190,160,255" }); } },
    { name: "Scatter", note: "the wisp scatters into a haze over every target", run: async (C) => { const L = spFoes(C); sfx("Magic2", .22);
      L.forEach((t, i) => spFly(C.from, { x: OX(t), y: OY(t) - hgt(t) * .95 }, tv(C, "fly"), { delay: i * 60, arc: 90, rgb: "190,160,255" })); await wait(tv(C, "fly") + (L.length - 1) * 60); } },
    { name: "Ghost-eyes", gate: true, note: "a violet haze, pale eyes open and wink round each head", run: async (C) => { const L = spFoes(C), Hz = tv(C, "haze"); C.hit = L.map((t, i) => spHit(C, t, i));
      markGate(); sfx("Stare", .3); vignette(.35, 240).catch(() => {});
      L.forEach((t, i) => { const hp = { x: OX(t), y: OY(t) - hgt(t) * .8 };
        addP("hit", { x: hp.x, y: hp.y, life: Hz + 260, draw: (c, p, u) => { const a = Math.sin(u * Math.PI); glow(c, p.x, p.y, hgt(t) * .55, "170,130,240", .35 * a); glow(c, p.x - 20, p.y + 10, hgt(t) * .35, SP_SOUL, .2 * a); } });
        for (let k = 0; k < 4; k++) { const an = k * Math.PI / 2 + i, rr = wid(t) * rnd(.5, .75), d0 = k * 90;
          addP("hit", { x: hp.x, y: hp.y, life: Hz, draw: (c, p, u) => { const ms = u * Hz - d0; if (ms < 0) return; const v = ms / (Hz - d0), open = Math.min(1, v * 4) * Math.min(1, (1 - v) * 4) * (Math.sin(ms / 70) > .85 ? .15 : 1);
            const x = p.x + Math.cos(an + v * 2) * rr, y = p.y + Math.sin(an + v * 2) * rr * .5, w = 11 * t.s, h = 6 * t.s * open;
            c.fillStyle = `rgba(240,235,255,${.9 * Math.min(1, open * 2)})`; c.beginPath(); c.ellipse(x, y, w, Math.max(.5, h), 0, 0, Math.PI * 2); c.fill();
            c.fillStyle = `rgba(60,20,90,${open})`; c.beginPath(); c.arc(x, y, 3 * t.s * open, 0, Math.PI * 2); c.fill(); glow(c, x, y, 16 * t.s, "190,160,255", .5 * open); } }); }
        if (C.hit[i]) bbShiver(t, Hz * .6).catch(() => {}); });
      await wait(Hz); vignette(0, 300).catch(() => {}); } },
    { name: "Status", note: "Dazed (stars) or Shaken (a cold shiver) on each target hit", run: async (C) => { const st = spOpt(C, "opt", SP_HALL), L = spFoes(C);
      L.forEach((t, i) => { (C.hit[i] ? spStatus(t, st) : spMiss(t)).catch(() => {}); }); await wait(650); } },
  ] });

// ───────── Enrage: 10 MP · Enraged; no Guard or Spell next turn
def("sp_enrage", { status: "approved", who: "blanche", boss: "spi", foes: 1, name: "Enrage", icon: "ic_enrage", tag: "Spell · 10 MP · one target · Enraged, no Guard or Spell next turn",
  intro: "Blanche's soul rises and shoots at the foe. The moment it touches, it turns red-hot with a sharp snap: a red flash, a puff of heat, and the foe lurches forward, its temper gone. The anger mark pops over its head (the Enraged cue).",
  rules: "The ◆ beat is the snap (the game rolls and applies Enraged there). On a resisted roll the wisp fizzles out against the foe.",
  tune: [TO("res", "Result", ["Hit", "Resisted"], 0), SP_TUNE_OUT(), T("fly", "Wisp flight (ms)", 260, 120, 600, 10), T("hold", "Hold after (ms)", 380, 100, 1000, 20)],
  beats: [
    { name: "Soul out", note: "the soul rises out of Blanche", run: async (C) => { C.from = await spSoulOut(C, SPI()); } },
    { name: "Shot", note: "the wisp shoots at the foe, reddening as it goes", run: async (C) => { const t = spFoes(C)[0]; sfx("Wind2", .22); await spFly(C.from, spChest(t), tv(C, "fly"), { arc: 30, rgb: "255,170,140" }); } },
    { name: "Snap", gate: true, note: "red-hot snap: flash, heat puff, the foe lurches, the anger mark", run: async (C) => { const t = spFoes(C)[0], c0 = spChest(t);
      markGate(); if (!spHit(C, t)) { sfx("Fire1", .15); bloom(c0, 30 * t.s, "255,170,140", 260); await spMiss(t); await wait(tv(C, "hold")); return; }
      sfx("Fire2", .3); sfx("Monster1", .22); bloom(c0, 80 * t.s, SP_RED, 380); sparks(c0, 14, "255,120,70", .9); shake(6, 160);
      for (let i = 0; i < 8; i++) addP("hit", { x: OX(t) + rnd(-20, 20) * t.s, y: OY(t) - hgt(t) * rnd(.5, .9), vx: rnd(-.6, .6), vy: rnd(-1.8, -1), life: rnd(400, 700), draw: (c, p, u) => glow(c, p.x, p.y, 12 * t.s, "255,200,180", .5 * (1 - u)) });
      statusBeat(t); flashActor(t, "#ff5a3a", 520).catch(() => {}); lean(t, 12 * face(t), 120).then(() => lean(t, 0, 220)).catch(() => {}); await spVein(t); await wait(tv(C, "hold")); } },
  ] });
