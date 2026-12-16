// ═════════ Hexer (Dark Fantasy Atlas) — curses, rot and poison. Loads after head.js. HOST-NEUTRAL (move-engine).
// Hina casts. Palette: sickly bile green, bruise purple and ash grey (never the Entropist's violet void + floor sigil).
// Family opening (hxCast): the HEX CLOCK, an upright witch mark at her hand: a ring split in four sections with thorn hooks and a
// crooked eye; one section fills with bile green on a soft tick while ash flakes and bile motes spiral into it.
// pixelfx: nox_acid (acid splat), nox_puddle (tar pool), nox_miasma (floor gas); small poison hits are drawn (hxSplat). RPG Maker MV: 059_poison, 041 heal, 051 powerup, 101 darkness.
// No text, no cut-ins: numbers, MISS and status icons are the game's own (gameNum, statusBeat).
// Symptom Shift already has its own shipped animation: not here.
const HX_BILE = "176,212,64", HX_ROT = "150,140,58", HX_BRUISE = "128,66,146", HX_PLUM = "70,30,84", HX_ASH = "156,150,142", HX_PALE = "232,242,196", HX_CRIM = "176,36,48", HX_INDIGO = "52,40,110";
const HX_HINA = () => WA();
const hxFoe = () => (TF_PAGE ? ORC : moveTarget(0)) || ORC;
// the ally a spell is cast on (page: Zarg, then Blanche, Keren); in the game the spell's targets
const hxAlly = (i = 0) => (TF_PAGE ? [ACT.zarg, ACT.blanche, ACT.keren][i] : moveTarget(i)) || WA();
// an option the game passes in (TF_GAME.<key>: variant, status picks …), else the page slider
const hxOpt = (C, k) => (!TF_PAGE && TF_GAME && TF_GAME[k] != null ? TF_GAME[k] : tv(C, k));
const HX_TPE = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const HX_HM = ["Hit", "Miss"];
const hxRes = (C, t) => moveCheck(t, () => ({ hit: tv(C, "res") !== 2, crit: tv(C, "res") === 1 }));      // RES_ONE: Hit · Critical · Miss
const hxHM = (C, t) => moveCheck(t, () => ({ hit: tv(C, "res") === 0, crit: false }));                       // HX_HM: Hit · Miss
const hxCl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ───────── shared helpers
// the hex clock: an upright witch mark, four sections, thorn hooks, a crooked eye; one section fills (one tick of the clock)
function hxMark(pt, R, life, { rgb = HX_BILE } = {}) {
  addP("hit", { x: pt.x, y: pt.y, life, draw: (c, p, u) => { const ms = u * life, g = EASE.outCubic(Math.min(1, ms / 180)), al = g * (u > .78 ? (1 - u) / .22 : 1), r = R * (.55 + .45 * g), rot = -u * .9;
    c.save(); c.translate(p.x, p.y); glow(c, 0, 0, r * 1.6, HX_PLUM, .5 * al);
    const f = hxCl((u - .12) / .42); if (f > 0) { c.fillStyle = `rgba(${rgb},${.42 * al})`; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r * .92, rot - Math.PI / 2, rot - Math.PI / 2 + f * Math.PI / 2); c.closePath(); c.fill(); }
    c.strokeStyle = `rgba(${rgb},${.95 * al})`; c.lineWidth = 2.6; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(${HX_ASH},${.75 * al})`; c.lineWidth = 1.3; c.beginPath(); c.arc(0, 0, r * .9, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(${rgb},${.9 * al})`; c.lineWidth = 2;
    for (let i = 0; i < 4; i++) { const an = rot + i * Math.PI / 2; c.beginPath(); c.moveTo(Math.cos(an) * r * .36, Math.sin(an) * r * .36); c.lineTo(Math.cos(an) * r * .9, Math.sin(an) * r * .9); c.stroke(); }
    for (let i = 0; i < 4; i++) { const an = rot + Math.PI / 4 + i * Math.PI / 2; c.beginPath(); c.moveTo(Math.cos(an) * r, Math.sin(an) * r);
      c.quadraticCurveTo(Math.cos(an) * r * 1.34, Math.sin(an) * r * 1.34, Math.cos(an + .28) * r * 1.3, Math.sin(an + .28) * r * 1.3); c.stroke(); }
    // the crooked eye opens once
    const ew = r * .3, eh = r * .17 * EASE.outCubic(hxCl(ms / 280)); c.strokeStyle = `rgba(${HX_PALE},${.9 * al})`; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-ew, eh * .3); c.quadraticCurveTo(0, -eh * 2, ew, -eh * .3); c.quadraticCurveTo(0, eh * 2, -ew, eh * .3); c.stroke();
    c.fillStyle = `rgba(${rgb},${al})`; c.beginPath(); c.ellipse(0, 0, r * .045, eh * .9 + .1, 0, 0, Math.PI * 2); c.fill(); c.restore(); } });
}
// ash flakes and bile motes spiral into a point
function hxGather(pt, a, ms, n) { for (let i = 0; i < n; i++) { const an0 = rnd(0, 6.28), d = rnd(55, 110) * a.s, del = rnd(0, ms * .45), ash = i % 3 === 0;
  addP("hit", { x: pt.x, y: pt.y, life: ms, comp: ash ? "source-over" : "lighter", draw: (c, p, u) => { const v = (u * ms - del) / (ms - del); if (v <= 0 || v >= 1) return; const e = EASE.inCubic(v), an = an0 + v * 2.4, rr = d * (1 - e), x = p.x + Math.cos(an) * rr, y = p.y + Math.sin(an) * rr * .8;
    if (ash) { c.save(); c.translate(x, y); c.rotate(an * 2); c.fillStyle = `rgba(${HX_ASH},${.85 * (1 - v * .5)})`; c.fillRect(-3 * a.s, -1.5 * a.s, 6 * a.s, 3 * a.s); c.restore(); }
    else { glow(c, x, y, 7 * a.s, HX_BILE, .8); glow(c, x, y, 2.4 * a.s, HX_PALE, .9); } } }); } }
// the cast every Hexer spell opens with; C.mk = where the mark hangs (spells fly out of it)
async function hxCast(C, { snd = "Darkness1", rgb = HX_BILE } = {}) { const a = HX_HINA(), ms = tv(C, "cast"), h = hand(a), pt = { x: h.x + face(a) * 30 * a.s, y: h.y - 16 * a.s };
  C.mk = pt; sfx(snd, .26); sfx("System_Tick", .32); hxMark(pt, 30 * a.s, ms + 340, { rgb }); hxGather(pt, a, ms, nP(C, 12));
  lean(a, -6 * a.baseFlip, ms * .6).catch(() => {}); flashActor(a, "#bcd77c", ms).catch(() => {});
  await wait(ms * .5); sfx("System_Tick", .24); await wait(ms * .5); lean(a, 7 * a.baseFlip, 110).then(() => lean(a, 0, 300)).catch(() => {}); return pt; }
// soft puffs that rise (acid hiss, steam, spore clouds); dark = drawn over, not added
function hxPuff(pt, rgb, n, s, { spread = 18, rise = .05, life = 900, dark = false, a0 = .45 } = {}) { for (let i = 0; i < n; i++) addP("hit", { x: pt.x + rnd(-spread, spread) * s, y: pt.y + rnd(-6, 6) * s, vx: rnd(-.02, .02), vy: -rise * rnd(.6, 1.4), life: life * rnd(.7, 1.1), r: rnd(6, 12) * s, comp: dark ? "source-over" : "lighter",
  draw: (c, p, u) => { const r = p.r * (1 + u * 1.6), k = Math.sin(Math.min(1, u * 3) * Math.PI / 2) * (1 - u); glow(c, p.x, p.y, r, rgb, a0 * k); } }); }
// a point on a soft curve from a to b (lift = how far the middle bows up)
const hxCurve = (a, b, lift) => (v) => ({ x: (1 - v) * (1 - v) * a.x + 2 * (1 - v) * v * (a.x + b.x) / 2 + v * v * b.x, y: (1 - v) * (1 - v) * a.y + 2 * (1 - v) * v * ((a.y + b.y) / 2 - lift) + v * v * b.y });
// a line that draws itself along that curve: ribbon, thread or chain; snapAt (ms) splits it from the middle and the halves recoil
function hxStrand(from, to, o = {}) { const { drawMs = 300, life = 900, rgb = "8,6,10", w = 6, lift = 60, wig = 0, comp = "source-over", glowRgb = null, chain = false, s = 1, snapAt = 0, a0 = 1 } = o;
  const at = hxCurve(from, to, lift), N = 30;
  const pt = (v, ms, f) => { const q = at(v), q2 = at(Math.min(1, v + .01)), dx = q2.x - q.x, dy = q2.y - q.y, L = Math.hypot(dx, dy) || 1, wv = wig * Math.sin(v * 13 - ms / 70) * (1 - f * .75) * Math.sin(v * Math.PI);
    return { x: q.x - dy / L * wv, y: q.y + dx / L * wv, an: Math.atan2(dy, dx) }; };
  addP("hit", { x: from.x, y: from.y, life, comp, draw: (c, p, u) => { const ms = u * life, f = Math.min(1, ms / drawMs), fade = u > .8 ? (1 - u) / .2 : 1;
    let segs = [[0, f]], al = fade * a0; if (snapAt && ms > snapAt) { const k = Math.min(1, (ms - snapAt) / 220); segs = [[0, .5 - .48 * k], [.5 + .48 * k, 1]]; al *= 1 - k; } if (al <= 0) return;
    for (const [v0, v1] of segs) { if (v1 <= v0) continue;
      if (chain) { const len = Math.hypot(to.x - from.x, to.y - from.y), n = Math.max(4, Math.round(len / (13 * s)));
        for (let j = 0; j <= n; j++) { const v = j / n; if (v < v0 || v > v1) continue; const q = pt(v, ms, f); c.save(); c.translate(q.x, q.y); c.rotate(q.an); c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = 2.4 * s;
          c.beginPath(); c.ellipse(0, 0, 7.5 * s, j % 2 ? 2 * s : 4.2 * s, 0, 0, Math.PI * 2); c.stroke(); if (glowRgb) glow(c, 0, 0, 9 * s, glowRgb, .35 * al); c.restore(); } continue; }
      if (glowRgb) { c.save(); c.globalCompositeOperation = "lighter"; c.strokeStyle = `rgba(${glowRgb},${.35 * al})`; c.lineWidth = w * 3; c.lineCap = "round"; c.beginPath(); for (let i = 0; i <= N; i++) { const q = pt(v0 + (v1 - v0) * i / N, ms, f); c[i ? "lineTo" : "moveTo"](q.x, q.y); } c.stroke(); c.restore(); }
      c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = w; c.lineCap = "round"; c.lineJoin = "round"; c.beginPath(); for (let i = 0; i <= N; i++) { const q = pt(v0 + (v1 - v0) * i / N, ms, f); c[i ? "lineTo" : "moveTo"](q.x, q.y); } c.stroke(); } } });
  return at; }
// a filter on the battler's art that comes in, holds and goes back (tint, outline); fn(k) → the CSS filter at strength k
function hxTint(t, fn, inMs, holdMs, outMs) { const m = t.media; if (!m) return Promise.resolve();
  return (async () => { await tween(inMs, EASE.sine, (k) => m.style.filter = fn(k)); await wait(holdMs); await tween(outMs, EASE.sine, (k) => m.style.filter = fn(1 - k)); m.style.filter = ""; })().catch(() => {}); }
// the universal buff beat (051_powerup + Powerup)
const hxBuff = (t, v = .28) => { clip("051_powerup_1", feet(t), { scale: t.s }); sfx("Powerup", v); };
// a run-up to a foe (DashA), for the Venomous Weapon free attack
async function hxRunTo(a, t, ms) { sfx("DashA", .4); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const p = bbReach([t]); await trailMove(a, p.x, p.y, ms); }
// a small wet poison hit: a bile flare and droplets thrown out (splash damage, a poisoned cut)
function hxSplat(C, pt, s) { addP("hit", { x: pt.x, y: pt.y, life: 300, draw: (c, p, u) => { glow(c, p.x, p.y, 30 * s * (.6 + u * .6), HX_BILE, .75 * (1 - u)); glow(c, p.x, p.y, 10 * s, HX_PALE, .9 * (1 - u)); } });
  for (let i = 0; i < nP(C, 8); i++) { const an = rnd(0, 6.28), sp = rnd(.12, .3); addP("hit", { x: pt.x, y: pt.y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - .08, g: .0009, life: rnd(320, 520), r: rnd(2, 4) * s, draw: (c, p, u) => { glow(c, p.x, p.y, p.r * 2.4, HX_BILE, .85 * (1 - u)); } }); } }
// small falling drops that fizz on the floor
function hxDrops(C, pt, s, n, rgb = HX_BILE, floorY = null) { for (let i = 0; i < n; i++) { const fy = floorY == null ? pt.y + rnd(40, 80) * s : floorY, x0 = pt.x + rnd(-10, 10) * s, del = rnd(0, 260);
  addP("hit", { x: x0, y: pt.y, life: 520 + del, draw: (c, p, u) => { const ms = u * (520 + del) - del; if (ms < 0) return; const v = Math.min(1, ms / 380), y = lerp(pt.y, fy, v * v);
    if (v < 1) { glow(c, p.x, y, 5 * s, rgb, .8); glow(c, p.x, y, 1.8 * s, HX_PALE, .9); } else { const k = (ms - 380) / 140; c.strokeStyle = `rgba(${rgb},${.8 * (1 - k)})`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(p.x, fy, 4 * s + k * 8 * s, (4 * s + k * 8 * s) * .3, 0, 0, Math.PI * 2); c.stroke(); } } }); } }

// ───────── Acid Splash: HR + 15 poison; hit or miss, up to two other creatures take 5 poison
const hxGlob = (s) => (c) => { c.globalCompositeOperation = "source-over"; c.fillStyle = "rgba(128,168,30,.96)";
  for (const [x, y, r] of [[0, 0, 11], [-7, 3, 7.5], [5, -5, 6.5], [-13, 0, 4.5]]) { c.beginPath(); c.arc(x * s, y * s, r * s, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = "rgba(214,236,110,.95)"; c.beginPath(); c.arc(3 * s, -4 * s, 3.2 * s, 0, Math.PI * 2); c.fill(); c.globalCompositeOperation = "lighter"; glow(c, 0, 0, 22 * s, HX_BILE, .35); };
def("hx_acid", { who: "hina", boss: "hex", foes: 3, name: "Acid Splash", icon: "ic_acid-splash", tag: "Offensive spell · one creature · HR + 15 poison · hit or miss, up to two others take 5 poison",
  intro: "Hina's hex clock ticks and she flicks her wrist: a lumpy yellow-green glob arcs high and bursts on the target in a wet splat. One or two smaller droplets peel off onto the splash targets (they land even when the main shot misses), and each spot hisses with a thin acid smoke.",
  rules: "The ◆ beat is the splat: the main target's damage or MISS lands there, the 5-poison droplets right after. 'Creatures' sets the main target plus how many splash targets.",
  tune: [T("n", "Creatures (main + splash)", 3, 1, 3, 1), TO("res", "Main target result", RES_ONE, 0), T("cast", "Cast (ms)", 380, 250, 900, 10), T("lob", "Glob flight (ms)", 380, 200, 800, 10), T("arc", "Arc height (px)", 90, 20, 200, 5),
    T("size", "Splat size (%)", 100, 60, 160, 5), T("dmg", "Damage shown (page)", 22, 1, 99, 1), T("splash", "Splash damage", 5, 1, 20, 1), T("hold", "Hold after (ms)", 420, 150, 1200, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks at her hand", run: async (C) => { C.L = ccTargets(C); C.r = hxRes(C, C.L[0]); await hxCast(C); } },
    { name: "Lob", note: "a lumpy glob arcs high, dripping", run: async (C) => { const t = C.L[0], a = HX_HINA(); sfx("Liquid", .4); lean(a, 9 * a.baseFlip, 90).then(() => lean(a, 0, 260)).catch(() => {});
      C.hp = C.r.hit ? center(t) : { x: OX(t) - face(t) * wid(t) * .9, y: OY(t) - 6 };
      await fly(C.mk, C.hp, { ms: tv(C, "lob"), arc: tv(C, "arc") * a.s, spin: .12, draw: hxGlob(a.s),
        trail: (x0, y0) => { if (rnd(0, 1) < .3) addP("hit", { x: x0, y: y0, vy: .05, g: .0009, life: 380, draw: (c, p, u) => glow(c, p.x, p.y, 4 * a.s, HX_BILE, .8 * (1 - u)) }); } }); } },
    { name: "Splat", gate: true, note: "the glob bursts (damage or MISS); droplets peel off onto the splash targets; acid hiss", run: async (C) => { const t = C.L[0], k = tv(C, "size") / 100; markGate(); sfx("Splash", .45);
      const spot = C.r.hit ? feet(t) : { x: C.hp.x, y: OY(t) - 4 }; const e = bbFx("nox_acid", spot, t, 1.15 * k, { rate: 1.25 }); tfStopAfter(e, 1100, 300); hxSplat(C, C.r.hit ? center(t) : { x: spot.x, y: spot.y - 12 * t.s }, t.s * 1.7 * k);
      if (C.r.hit) { flashActor(t, "#c8e85a", 300).catch(() => {}); hitReact(t, C.r.crit ? "strong" : "normal"); gameNum(t, tv(C, "dmg"), { element: "poison", crit: C.r.crit }); } else gameNum(t, 0, { kind: "miss" });
      const from = { x: spot.x, y: spot.y - hgt(t) * .35 }, rest = C.L.slice(1);
      await Promise.all(rest.map((o, i) => (async () => { await wait(70 + i * 60); sfx("Liquid", .25); await fly(from, center(o), { ms: 300, arc: 70 * o.s, spin: .2, draw: hxGlob(o.s * .45) });
        hxSplat(C, center(o), o.s); flashActor(o, "#c8e85a", 240).catch(() => {}); hitReact(o, "normal"); gameNum(o, tv(C, "splash"), { element: "poison" }); hxPuff(center(o), "190,226,110", nP(C, 4), o.s, { rise: .07, life: 800 }); })()));
      sfx("Fire1", .14); hxPuff({ x: spot.x, y: spot.y - hgt(t) * (C.r.hit ? .4 : .05) }, "190,226,110", nP(C, 8), t.s, { rise: .07, life: 900 }); await wait(200); } },
    { name: "Hiss", note: "thin acid smoke rises and fades", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Aura of Decay: a melee attacker takes 10 / 15 / 20 poison (by the Hexer's level), hit or miss
def("hx_decay", { who: "hina", boss: "hex", side: "ally", foes: 1, name: "Aura of Decay", icon: "ic_aura-of-decay", tag: "Spell · one creature · scene · any creature that makes a melee attack against it takes 10 poison (15 at Lv 20, 20 at Lv 40), even on a miss",
  intro: "Rot-brown spores and withered leaves rise from the ally's feet and start a slow orbit round them. The orbit tightens into a faint sickly-olive outline on the body that lingers a beat, then fades. The last option previews the bite: when a foe strikes the ally in melee, a puff of thorny spores bursts on the attacker.",
  rules: "The ◆ beat is the outline closing (the game sets the aura; the buff beat plays). The bite is a separate trigger in the game (a melee attack on the bearer); shown here only as a preview, with the damage by the Hexer's level.",
  tune: [TO("bite", "Preview: a foe's melee attack gets bitten", ["No", "Yes"], 0), TO("lvl", "Hexer level (bite damage)", ["Below 20 · 10", "20+ · 15", "40+ · 20"], 0), T("cast", "Cast (ms)", 360, 250, 900, 10),
    T("rise", "Spores rise and orbit (ms)", 700, 300, 1300, 20), T("tight", "Orbit tightens (ms)", 320, 150, 700, 10), T("line", "Outline lingers (ms)", 420, 200, 1200, 20), T("hold", "Hold after (ms)", 320, 100, 1000, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks; rot motes drift to the ally", run: async (C) => { await hxCast(C, { rgb: "176,196,70" }); const t = hxAlly(); for (let i = 0; i < 3; i++) homing("hit", C.mk, feet(t), HX_ROT, { ms: 300, arc: 40, r: 4 * t.s }); await wait(220); } },
    { name: "Spores", note: "spores and dead leaves rise from the feet and orbit", run: async (C) => { const t = hxAlly(), R = tv(C, "rise"), G = tv(C, "tight"), Tot = R + G + 260; sfx("Pollen", .42);
      for (let i = 0; i < nP(C, 22); i++) { const leaf = i % 3 === 0, an0 = rnd(0, 6.28), sp = rnd(.0028, .0042) * (i % 2 ? 1 : .8), h0 = rnd(.15, .9), del = rnd(0, R * .35), r0 = rnd(.6, .85);
        addP("hit", { x: OX(t), y: OY(t), life: Tot, comp: leaf ? "source-over" : "lighter", draw: (c, p, u) => { const ms = u * Tot - del; if (ms < 0) return; const up = EASE.outCubic(hxCl(ms / (R * .6))), cl = hxCl((ms - R) / G), an = an0 + ms * sp;
          const rad = wid(t) * r0 * (1 - .55 * EASE.inCubic(cl)), x = p.x + Math.cos(an) * rad, y = p.y - hgt(t) * h0 * up + Math.sin(an) * rad * .32, al = Math.min(1, ms / 160) * (1 - cl * .85) * (u > .9 ? (1 - u) / .1 : 1);
          if (leaf) { c.save(); c.translate(x, y); c.rotate(an * 1.5); c.fillStyle = `rgba(112,96,44,${.9 * al})`; c.beginPath(); c.ellipse(0, 0, 5 * t.s, 2.2 * t.s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = `rgba(70,58,28,${al})`; c.lineWidth = 1; c.beginPath(); c.moveTo(-5 * t.s, 0); c.lineTo(5 * t.s, 0); c.stroke(); c.restore(); }
          else { glow(c, x, y, 6 * t.s, HX_ROT, .85 * al); glow(c, x, y, 2 * t.s, "214,220,140", al); } } }); }
      await wait(R); } },
    { name: "Outline", gate: true, note: "the orbit tightens into a sickly-olive outline on the ally (buff beat)", run: async (C) => { const t = hxAlly(), G = tv(C, "tight"); await wait(G); markGate(); sfx("Twine", .35); hxBuff(t, .22);
      hxTint(t, (k) => `drop-shadow(0 0 ${2.5 * k}px rgba(150,160,50,${.95 * k})) drop-shadow(0 0 ${7 * k}px rgba(110,96,40,${.6 * k}))`, 180, tv(C, "line"), 380);
      hxPuff(center(t), HX_ROT, nP(C, 6), t.s, { spread: 24, rise: .03, life: 900, a0: .3 }); await wait(tv(C, "line")); } },
    { name: "Preview · bite (separate trigger)", note: "a foe strikes the ally in melee: thorny spores burst on the attacker", run: async (C) => { if (tv(C, "bite") !== 1 || !TF_PAGE) { await wait(tv(C, "hold")); return; }
      const f = ORC, t = hxAlly(); sfx("DashA", .3); await slide(f, -face(f) * -60 * f.s, 200); sfx("Blow1", .3); hitReact(t, "normal"); await wait(80);
      sfx("Poison", .38); sfx("Pollen", .25); const c0 = center(f);
      for (let i = 0; i < nP(C, 10); i++) { const an = rnd(0, 6.28), L = rnd(14, 26) * f.s; addP("hit", { x: c0.x, y: c0.y, life: 420, comp: "source-over", draw: (c, p, u) => { const r0 = 8 * f.s + u * 30 * f.s; c.strokeStyle = `rgba(92,74,34,${1 - u})`; c.lineWidth = 2.2; c.beginPath(); c.moveTo(p.x + Math.cos(an) * r0, p.y + Math.sin(an) * r0); c.lineTo(p.x + Math.cos(an) * (r0 + L), p.y + Math.sin(an) * (r0 + L)); c.stroke(); } }); }
      hxPuff(c0, HX_ROT, nP(C, 8), f.s, { spread: 22, rise: .05, life: 800, a0: .55 }); flashActor(f, "#b5b060", 260).catch(() => {}); hitReact(f, "normal"); gameNum(f, [10, 15, 20][tv(C, "lvl")], { element: "poison" });
      await slide(f, 0, 260); await wait(tv(C, "hold")); } },
  ] });

// ───────── Blind: -2 Accuracy for the scene (cleansable)
def("hx_blind", { who: "hina", boss: "hex", foes: 1, name: "Blind", icon: "ic_blind", tag: "Offensive spell · one creature · scene · -2 to Accuracy Checks · a cleanse ends it",
  intro: "The only matte spell of the set: a ribbon of pure ink-black shadow, no glow, snakes from Hina's hex mark to the target's head. It wraps twice like a blindfold and cinches tight with a snap; the top of the head darkens for a moment and two faint eye-glints go out.",
  rules: "The ◆ beat is the cinch (the game sets Blind). On a miss the ribbon whips past the head and frays.",
  tune: [TO("res", "Result", HX_HM, 0), T("cast", "Cast (ms)", 360, 250, 900, 10), T("snake", "Ribbon snakes to the head (ms)", 380, 200, 800, 10), T("wrap", "Wraps twice (ms)", 360, 180, 800, 10),
    T("width", "Ribbon width (px)", 7, 3, 14, 1), T("hold", "Hold after (ms)", 460, 150, 1200, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks", run: async (C) => { C.r = hxHM(C, hxFoe()); await hxCast(C, { snd: "Darkness2", rgb: "190,200,150" }); } },
    { name: "Ribbon", note: "an ink-black ribbon snakes from the mark to the head", run: async (C) => { const t = hxFoe(), S = tv(C, "snake"), hd = { x: OX(t), y: OY(t) - hgt(t) * .84 };
      const to = C.r.hit ? hd : { x: hd.x - face(t) * wid(t) * 1.1, y: hd.y - 30 * t.s }; sfx("Twine", .25);
      hxStrand(C.mk, to, { drawMs: S, life: S + (C.r.hit ? tv(C, "wrap") + 260 : 420), w: tv(C, "width") * t.s, lift: 70 * t.s, wig: 16 * t.s, s: t.s, rgb: "10,8,12" }); await wait(S); } },
    { name: "Cinch", gate: true, note: "it wraps twice round the head and cinches with a snap; the eye-glints go out", run: async (C) => { const t = hxFoe(), Wr = tv(C, "wrap"), hd = { x: OX(t), y: OY(t) - hgt(t) * .84 };
      if (!C.r.hit) { markGate(); gameNum(t, 0, { kind: "miss" }); for (let i = 0; i < nP(C, 8); i++) addP("hit", { x: hd.x - face(t) * wid(t) * 1.1 + rnd(-10, 10), y: hd.y - 30 * t.s + rnd(-8, 8), vx: rnd(-.06, .06), vy: rnd(-.04, .06), life: rnd(400, 700), comp: "source-over", draw: (c, p, u) => { c.fillStyle = `rgba(12,10,14,${1 - u})`; c.fillRect(p.x, p.y, 4 * t.s, 2 * t.s); } }); await wait(300); return; }
      sfx("Twine", .4); const rx = wid(t) * .34, ry = rx * .3, Tot = Wr + tv(C, "hold") + 200;
      // eye glints: two pale points that go out at the cinch
      addP("hit", { x: hd.x + face(t) * -wid(t) * .1, y: hd.y + 6 * t.s, life: Wr + 260, draw: (c, p, u) => { const k = u * (Wr + 260) < Wr ? 1 : 1 - (u * (Wr + 260) - Wr) / 260; for (const dx of [-7, 7]) { glow(c, p.x + dx * t.s, p.y, 6 * t.s, "255,250,220", .8 * k); } } });
      addP("hit", { x: hd.x, y: hd.y + 4 * t.s, life: Tot, comp: "source-over", draw: (c, p, u) => { const ms = u * Tot, f = hxCl(ms / Wr), cin = ms > Wr ? 1 - .22 * EASE.outCubic(hxCl((ms - Wr) / 120)) : 1, al = u > .7 ? (1 - u) / .3 : 1;
        c.strokeStyle = `rgba(10,8,12,${al})`; c.lineWidth = tv(C, "width") * t.s; c.lineCap = "round";
        for (let loop = 0; loop < 2; loop++) { const lf = hxCl(f * 2 - loop); if (lf <= 0) continue; c.beginPath(); c.ellipse(p.x, p.y + loop * 7 * t.s, rx * cin, ry * cin, -.08, Math.PI * .5, Math.PI * .5 + lf * Math.PI * 2); c.stroke(); }
        if (ms > Wr) { const d = hxCl((ms - Wr) / 500); glow(c, p.x, p.y, rx * 1.1, "0,0,0", .55 * Math.sin(d * Math.PI)); } } });
      await wait(Wr); markGate(); sfx("Darkness2", .38); squash(t, 1.05, .95, 70).then(() => squash(t, 1, 1, 220)).catch(() => {}); flash("#000", .12, 20, 120).catch(() => {}); statusBeat(t); await wait(200); } },
    { name: "Hold", note: "the blindfold sits, then fades", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Deteriorate: Slow / Dazed / Weak / Shaken + a mark on the soul (keeps one status when it would recover)
const HX_DET = ["Slow", "Dazed", "Weak", "Shaken"];
const HX_RUNE = [[[0, -1], [0, .9]], [[0, -.35], [-.55, -.75], [-.7, -.4]], [[0, -.35], [.55, -.75], [.7, -.4]], [[-.45, .3], [.45, .3]], [[-.25, .9], [.25, .9]]];
function hxRuneDraw(c, x, y, R, f, rgb, al, w) { const n = HX_RUNE.length; c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = w; c.lineCap = "round"; c.lineJoin = "round";
  HX_RUNE.forEach((st, i) => { const g = hxCl(f * n - i); if (g <= 0) return; c.beginPath(); c.moveTo(x + st[0][0] * R, y + st[0][1] * R); const segs = st.length - 1;
    for (let j = 1; j < st.length; j++) { const gj = hxCl(g * segs - (j - 1)); if (gj <= 0) break; const a = st[j - 1], b = st[j]; c.lineTo(x + lerp(a[0], b[0], gj) * R, y + lerp(a[1], b[1], gj) * R); } c.stroke(); }); }
function hxCracks(t, ms, life, n) { const c0 = center(t), rays = [];
  for (let i = 0; i < n; i++) { const an = i / n * Math.PI * 2 + rnd(-.3, .3), pts = [[0, 0]]; let x = 0, y = 0, a = an; for (let k = 0; k < 4; k++) { a += rnd(-.5, .5); const L = rnd(.1, .16); x += Math.cos(a) * L; y += Math.sin(a) * L * 1.5; pts.push([x, y]); } rays.push(pts); }
  addP("hit", { x: c0.x, y: c0.y, life, comp: "source-over", draw: (c, p, u) => { const t0 = u * life, f = hxCl(t0 / ms), al = u > .7 ? (1 - u) / .3 : 1, W = wid(t), H = hgt(t) * .5;
    for (const pts of rays) { const m = (pts.length - 1) * f; c.beginPath(); c.moveTo(p.x, p.y); for (let j = 1; j <= Math.ceil(m); j++) { const a = pts[j - 1], b = pts[j], g = Math.min(1, m - (j - 1)); c.lineTo(p.x + lerp(a[0], b[0], g) * W, p.y + lerp(a[1], b[1], g) * H); }
      c.strokeStyle = `rgba(60,8,14,${.95 * al})`; c.lineWidth = 3 * t.s; c.stroke(); c.strokeStyle = `rgba(220,90,90,${.7 * al})`; c.lineWidth = 1 * t.s; c.stroke(); } } }); }
function hxStatusCue(C, t, k) { statusBeat(t);
  if (k === 0) { sfx("Down1", .3); ring(feet(t), { rgb: "140,150,190", r0: 100 * t.s, r1: 22 * t.s, ms: 700, w: 4, s: 1 }); }
  else if (k === 1) { sfx("Down2", .26); bbStars(t, 1000); }
  else if (k === 2) { sfx("Down2", .3); bbFalling(C, t, "150,130,200"); lean(t, -7, 260).then(() => lean(t, 0, 500)).catch(() => {}); }
  else { sfx("Down1", .28); bbShiver(t, 420).catch(() => {}); } }
def("hx_det", { who: "hina", boss: "hex", foes: 1, name: "Deteriorate", icon: "ic_deteriorate", tag: "Offensive spell · one creature · scene · Slow, Dazed, Weak or Shaken · when it would recover, you choose one status it keeps",
  intro: "A dull crimson rune is drawn stroke by stroke on the target's chest, then hammered in with a dark flash. Hairline cracks spread out from it over the body like a breaking pot; the chosen status lands on the last crack, and a small crimson brand stays on the chest.",
  rules: "The ◆ beat is the hammer blow (the game sets the status and the mark). Pick the status below; on a miss the rune crumbles before it is driven in.",
  tune: [TO("res", "Result", HX_HM, 0), TO("st", "Status", HX_DET, 2), T("cast", "Cast (ms)", 360, 250, 900, 10), T("draw", "Rune is drawn (ms)", 440, 200, 900, 10), T("crack", "Cracks spread (ms)", 360, 150, 800, 10),
    T("brand", "Brand stays (ms)", 700, 200, 1600, 20), T("size", "Rune size (%)", 100, 60, 160, 5), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks, an ominous bell", run: async (C) => { C.r = hxHM(C, hxFoe()); sfx("Bell1", .2); await hxCast(C, { rgb: "200,80,80" }); } },
    { name: "Rune", note: "a crimson rune is drawn on the chest, stroke by stroke", run: async (C) => { const t = hxFoe(), D = tv(C, "draw"), c0 = center(t), R = 26 * t.s * tv(C, "size") / 100; sfx("Darkness1", .22); C.ru = { c0, R, hit: 0, end: 0 };
      homing("hit", C.mk, c0, HX_CRIM, { ms: 200, arc: 30, r: 4 * t.s });
      const life = D + tv(C, "crack") + tv(C, "brand") + 500; addP("hit", { x: c0.x, y: c0.y, life, draw: (c, p, u) => { const ms = u * life, f = hxCl(ms / D); if (C.ru.hit && p.hT == null) p.hT = p.t; if (C.ru.end && p.eT == null) p.eT = p.t; const h = p.hT != null ? hxCl(1 - (p.t - p.hT) / 260) : 0, gone = p.eT != null ? hxCl((p.t - p.eT) / 300) : 0;
        if (gone >= 1) return; const brand = p.hT != null && p.t - p.hT > 400 ? .55 : 1, al = (1 - gone) * (u > .85 ? (1 - u) / .15 : 1);
        glow(c, p.x, p.y, R * (1.3 + h), HX_CRIM, (.25 + .6 * h) * al); hxRuneDraw(c, p.x, p.y, R * brand, f, h > 0 ? "255,170,160" : HX_CRIM, .95 * al, 3 * t.s * brand); } });
      await wait(D); } },
    { name: "Hammer", gate: true, note: "driven in with a dark flash; cracks spread; the status lands on the last crack", run: async (C) => { const t = hxFoe(); markGate();
      if (!C.r.hit) { C.ru.end = 1; sfx("Break", .2); shards("hit", C.ru.c0, HX_CRIM, nP(C, 10), .4); gameNum(t, 0, { kind: "miss" }); await wait(360); return; }
      C.ru.hit = 1; sfx("Darkness3", .42); sfx("Break", .18); flash("#2a060a", .28, 20, 140).catch(() => {}); squash(t, 1.08, .9, 70).then(() => squash(t, 1, 1, 220)).catch(() => {}); flashActor(t, "#a8303a", 260).catch(() => {});
      hxCracks(t, tv(C, "crack"), tv(C, "crack") + tv(C, "brand") * .7 + 300, 6); await wait(tv(C, "crack")); hxStatusCue(C, t, hxOpt(C, "st")); await wait(220); } },
    { name: "Brand", note: "the cracks fade; a small crimson brand stays on the chest", run: async (C) => { await wait(C.r.hit ? tv(C, "brand") : 200); C.ru.end = 1; await wait(300); } },
  ] });

// ───────── Muddle: -2 Magic Checks for the scene (cleansable)
function hxEye(c, x, y, s, rgb, al, open) { c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = 1.6; const w = 9 * s, h = 5 * s * open; c.beginPath(); c.moveTo(-w + x, y); c.quadraticCurveTo(x, y - h * 2, x + w, y); c.quadraticCurveTo(x, y + h, x - w, y); c.stroke(); glow(c, x, y, 3.5 * s, rgb, al * open); }
function hxSpiral(c, x, y, s, rgb, al, rot) { c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = 1.5; c.beginPath(); for (let i = 0; i <= 30; i++) { const an = rot + i * .42, r = i * .32 * s; c[i ? "lineTo" : "moveTo"](x + Math.cos(an) * r, y + Math.sin(an) * r); } c.stroke(); }
def("hx_muddle", { who: "hina", boss: "hex", foes: 1, name: "Muddle", icon: "ic_muddle", tag: "Offensive spell · one creature · scene · -2 to Magic Checks · a cleanse ends it",
  intro: "Pale lavender spirals and half-open eyes bloom round the target's head and drift in a lazy, off-beat orbit. The body sways with a slow ripple and a faint double image, then the visions sink into the head and the sway settles.",
  rules: "The ◆ beat is the visions sinking in (the game sets Muddle). On a miss they scatter and fade.",
  tune: [TO("res", "Result", HX_HM, 0), T("cast", "Cast (ms)", 360, 250, 900, 10), T("drift", "Visions drift (ms)", 680, 300, 1300, 20), T("sink", "Sink in (ms)", 300, 150, 700, 10), T("sway", "Double-image split (px)", 7, 0, 16, 1),
    T("hold", "Hold after (ms)", 400, 150, 1200, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks", run: async (C) => { C.r = hxHM(C, hxFoe()); await hxCast(C, { rgb: "206,186,240" }); } },
    { name: "Visions", note: "spirals and half-open eyes orbit the head; the body sways with a double image", run: async (C) => { const t = hxFoe(), D = tv(C, "drift"), Sk = tv(C, "sink"), hd = head(t), Tot = D + Sk + 80; sfx("Magic3", .34);
      for (let i = 0; i < 6; i++) { const eye = i % 2 === 0, an0 = i * Math.PI / 3, sp = (i % 3 === 0 ? .0019 : i % 3 === 1 ? .0026 : .0015) * (i % 2 ? -1 : 1), bob = rnd(0, 6);
        addP("hit", { x: hd.x, y: hd.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, sk = hxCl((ms - D) / Sk), an = an0 + ms * sp, R = wid(t) * .62 * (C.r.hit ? 1 - EASE.inCubic(sk) : 1 + sk * .8), al = Math.min(1, ms / 220) * (1 - sk);
          const x = p.x + Math.cos(an) * R, y = p.y - 4 * t.s + Math.sin(an) * R * .38 + Math.sin(ms / 260 + bob) * 5 * t.s; if (al <= 0) return;
          if (eye) hxEye(c, x, y, t.s, "220,200,255", .9 * al, .35 + .25 * Math.sin(ms / 400 + bob)); else hxSpiral(c, x, y, t.s, "200,180,240", .85 * al, ms / 300 + bob); } }); }
      const sw = tv(C, "sway") * t.s; (async () => { for (let i = 0; i < 3; i++) { afterimage(t, { opacity: .3, ms: 420, filter: "sepia(1) saturate(3) hue-rotate(220deg) brightness(1.3)" }); await slide(t, (i % 2 ? -1 : 1) * sw, D / 3, t.dy); } })().catch(() => {});
      lean(t, 3, D * .5).then(() => lean(t, -2, D * .5)).catch(() => {}); await wait(D); } },
    { name: "Sink", gate: true, note: "the visions sink into the head; the sway settles", run: async (C) => { const t = hxFoe(); await wait(tv(C, "sink")); markGate(); slide(t, 0, 200, t.dy).catch(() => {}); lean(t, 0, 260).catch(() => {});
      if (!C.r.hit) { gameNum(t, 0, { kind: "miss" }); await wait(300); return; }
      sfx("Darkness1", .32); flashActor(t, "#d6c4ff", 360).catch(() => {}); hxGlowPulse(head(t), 30 * t.s, "200,180,240", 420); statusBeat(t); await wait(200); } },
    { name: "Hold", note: "", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });
// a one-shot soft pulse on a point (no looping light)
function hxGlowPulse(pt, r, rgb, ms) { addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => glow(c, p.x, p.y, r * (1 + u * .6), rgb, .8 * Math.sin(u * Math.PI)) }); }

// ───────── Plague: a Weak or Shaken creature recovers from it and becomes Poisoned
const HX_HAZE = [["Weak", "150,130,220"], ["Shaken", "200,190,170"]];
def("hx_plague", { who: "hina", boss: "hex", foes: 1, name: "Plague", icon: "ic_plague", tag: "Offensive spell · one Weak or Shaken creature · it recovers from one of them and becomes Poisoned",
  intro: "The target's Weak or Shaken haze is pulled inward and curdles into a green-black boil at its chest. Swollen green bubbles rise and pop, a cloud of tiny gnat specks swarms in, and the whole body takes a sickly green tint as Poisoned lands.",
  rules: "The ◆ beat is the boil bursting (the game removes the old status and sets Poisoned). Pick which status is used up; on a miss the haze springs back out.",
  tune: [TO("res", "Result", HX_HM, 0), TO("used", "Status used up", HX_HAZE.map((h) => h[0]), 0), T("cast", "Cast (ms)", 360, 250, 900, 10), T("pull", "Haze pulled in (ms)", 420, 200, 900, 10),
    T("swarm", "Swarm and tint (ms)", 700, 300, 1400, 20), T("gnats", "Gnat specks", 16, 0, 40, 1), T("hold", "Hold after (ms)", 320, 100, 1000, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks", run: async (C) => { C.r = hxHM(C, hxFoe()); await hxCast(C); } },
    { name: "Pull", note: "the old status haze is drawn in to the chest", run: async (C) => { const t = hxFoe(), Pm = tv(C, "pull"), rgb = HX_HAZE[hxOpt(C, "used")][1], c0 = center(t); sfx("Darkness1", .22);
      for (let i = 0; i < nP(C, 16); i++) { const an = rnd(0, 6.28), d = rnd(.5, .9) * wid(t); const from = { x: c0.x + Math.cos(an) * d, y: c0.y + Math.sin(an) * d * .9 };
        addP("hit", { x: from.x, y: from.y, life: Pm, draw: (c, p, u) => { const e = EASE.inCubic(u), x = lerp(from.x, c0.x, e), y = lerp(from.y, c0.y, e); glow(c, x, y, 9 * t.s * (1 - u * .5), rgb, .55 * Math.sin(Math.min(1, u * 2) * Math.PI / 2)); } }); }
      await wait(Pm); } },
    { name: "Boil", gate: true, note: "a green-black boil bursts; bubbles pop, gnats swarm, a sickly green tint (Poisoned)", run: async (C) => { const t = hxFoe(), c0 = center(t), S = tv(C, "swarm"); markGate();
      if (!C.r.hit) { gameNum(t, 0, { kind: "miss" }); shards("hit", c0, HX_HAZE[hxOpt(C, "used")][1], nP(C, 10), .5); await wait(300); return; }
      sfx("Liquid", .42); sfx("Down2", .3); sfx("Poison", .25); clip("059_poison", c0, { scale: t.s * .85 }); bbShiver(t, 360).catch(() => {});
      addP("hit", { x: c0.x, y: c0.y, life: 520, comp: "source-over", draw: (c, p, u) => { const r = 18 * t.s * (.4 + EASE.outCubic(Math.min(1, u * 2.2))), al = u > .6 ? (1 - u) / .4 : 1; const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r); g.addColorStop(0, `rgba(20,30,10,${.9 * al})`); g.addColorStop(.7, `rgba(60,90,20,${.8 * al})`); g.addColorStop(1, "rgba(60,90,20,0)"); c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.fill(); } });
      for (let i = 0; i < nP(C, 9); i++) { const x0 = c0.x + rnd(-.35, .35) * wid(t), y0 = c0.y + rnd(-.1, .35) * hgt(t), rr = rnd(3, 7) * t.s, popAt = rnd(.55, .9), del = rnd(0, 260);
        addP("hit", { x: x0, y: y0, life: 700 + del, draw: (c, p, u) => { const ms = u * (700 + del) - del; if (ms < 0) return; const v = ms / 700, y = y0 - v * 40 * t.s;
          if (v < popAt) { c.strokeStyle = `rgba(190,230,90,.9)`; c.lineWidth = 1.6; c.beginPath(); c.arc(p.x, y, rr * (.6 + v * .7), 0, 7); c.stroke(); glow(c, p.x - rr * .3, y - rr * .3, rr * .5, HX_PALE, .6); }
          else { const k = (v - popAt) / (1 - popAt); c.strokeStyle = `rgba(190,230,90,${1 - k})`; c.lineWidth = 1.2; for (let j = 0; j < 5; j++) { const an = j * 1.256, r0 = rr * (1 + k), r1 = rr * (1.5 + k * 1.5); c.beginPath(); c.moveTo(p.x + Math.cos(an) * r0, y + Math.sin(an) * r0); c.lineTo(p.x + Math.cos(an) * r1, y + Math.sin(an) * r1); c.stroke(); } } } }); }
      for (let i = 0; i < Math.round(tv(C, "gnats") * dens(C)); i++) { const ph = rnd(0, 6.28), sx = rnd(.4, .8), sy = rnd(.2, .5), fx = rnd(.004, .009), fy = rnd(.005, .011), inn = rnd(0, 250);
        addP("hit", { x: c0.x, y: c0.y, life: S + 300, comp: "source-over", draw: (c, p, u) => { const ms = u * (S + 300), k = EASE.outCubic(hxCl((ms - inn) / 300)); if (k <= 0) return; const x = p.x + Math.sin(ms * fx + ph) * wid(t) * sx * (2 - k), y = p.y + Math.cos(ms * fy + ph * 1.3) * hgt(t) * sy - (1 - k) * 60 * t.s;
          c.fillStyle = `rgba(22,26,12,${.95 * (u > .8 ? (1 - u) / .2 : 1)})`; c.fillRect(x, y, 2.4 * t.s, 2.4 * t.s); } }); }
      hxTint(t, (k) => `sepia(${.55 * k}) hue-rotate(${45 * k}deg) saturate(${1 + .9 * k}) brightness(${1 - .12 * k})`, 260, S - 260, 400); statusBeat(t); await wait(S); } },
    { name: "Hold", note: "", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Pressure: up to three creatures; the next MP they spend costs 10 more or the effect is lost
const HX_RES3 = ["All hit", "The second target is missed", "All miss"];
def("hx_press", { who: "hina", boss: "hex", foes: 3, name: "Pressure", icon: "ic_pressure", tag: "Offensive spell · up to three creatures · 5 MP each · the next time one spends MP it pays 10 more or loses the effect",
  intro: "No particles on the targets: the air over each one darkens into an indigo lens that drops like a weight. The bodies squash down hard while a ring of heat-haze rolls out along the floor, then they push back up slowly, a faint grey-blue haze left on their heads.",
  rules: "The ◆ beat is the first lens landing (the game sets Pressure on each target hit). A missed target sidesteps the lens and gets MISS.",
  tune: [T("n", "Targets", 3, 1, 3, 1), TO("res", "Result", HX_RES3, 0), T("cast", "Cast (ms)", 340, 250, 900, 10), T("drop", "Lens drops (ms)", 300, 150, 700, 10), T("gap", "Stagger between targets (ms)", 70, 0, 250, 10),
    T("sq", "Squash (%)", 22, 5, 40, 1), T("rec", "Slow push back up (ms)", 620, 250, 1200, 20), T("hold", "Hold after (ms)", 260, 100, 1000, 20)],
  beats: [
    { name: "Cast", note: "the hex clock ticks", run: async (C) => { C.L = ccTargets(C); const m = tv(C, "res"); C.R = C.L.map((t, i) => moveCheck(t, () => ({ hit: m === 0 || (m === 1 && i !== 1), crit: false }))); await hxCast(C, { rgb: "150,150,220" }); } },
    { name: "Lens", note: "an indigo lens forms over each target", run: async (C) => { sfx("Darkness4", .3); fdim(.14, 200, "#0a0818").catch(() => {});
      C.L.forEach((t, i) => { const hd = head(t), Dr = tv(C, "drop"), life = 260 + Dr + i * tv(C, "gap") + 260;
        addP("hit", { x: hd.x, y: hd.y, life, comp: "source-over", draw: (c, p, u) => { const ms = u * life, inA = hxCl(ms / 200), dv = hxCl((ms - 260 - i * tv(C, "gap")) / Dr), y = p.y - 80 * t.s * (1 - EASE.inCubic(dv)) - 6 * t.s, al = inA * (dv >= 1 ? 1 - hxCl((ms - 260 - i * tv(C, "gap") - Dr) / 220) : 1);
          if (al <= 0) return; const rx = wid(t) * .55 * (1 + dv * .25), ry = rx * .28; const g = c.createRadialGradient(p.x, y, 0, p.x, y, rx); g.addColorStop(0, `rgba(${HX_INDIGO},${.75 * al})`); g.addColorStop(.75, `rgba(30,22,70,${.5 * al})`); g.addColorStop(1, "rgba(30,22,70,0)");
          c.fillStyle = g; c.save(); c.translate(p.x, y); c.scale(1, ry / rx); c.beginPath(); c.arc(0, 0, rx, 0, 7); c.fill(); c.restore(); c.strokeStyle = `rgba(110,100,190,${.55 * al})`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(p.x, y, rx * .8, ry * .8, 0, 0, Math.PI * 2); c.stroke(); } }); });
      await wait(260); } },
    { name: "Weight", gate: true, note: "the lenses drop: bodies squash, heat-haze rolls out on the floor", run: async (C) => { const Dr = tv(C, "drop"), q = tv(C, "sq") / 100; await wait(Dr); markGate(); sfx("Down1", .38); sfx("Hammer", .16); shake(4, 220).catch(() => {});
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], r = C.R[i]; if (i) await wait(tv(C, "gap"));
        if (!r.hit) { gameNum(t, 0, { kind: "miss" }); slide(t, face(t) * 24 * t.s, 120, t.dy).then(() => slide(t, 0, 260, t.dy)).catch(() => {}); continue; }
        squash(t, 1 + q * .6, 1 - q, 70, EASE.out).then(() => squash(t, 1, 1, tv(C, "rec"), EASE.inOutCubic || EASE.sine)).catch(() => {});
        ring(feet(t), { rgb: "110,110,170", r0: 20 * t.s, r1: 150 * t.s, ms: 560, w: 3, s: 1 }); (async () => { await wait(90); ring(feet(t), { rgb: "90,96,140", r0: 14 * t.s, r1: 110 * t.s, ms: 520, w: 2, s: 1 }); })().catch(() => {});
        const hd = head(t); addP("hit", { x: hd.x, y: hd.y, life: tv(C, "rec") + 500, draw: (c, p, u) => glow(c, p.x, p.y + 6 * t.s, wid(t) * .45, "120,130,170", .32 * Math.sin(u * Math.PI)) }); }
      await wait(tv(C, "rec") * .7); fdim(0, 300).catch(() => {}); } },
    { name: "Hold", note: "", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Seething Blight: a Slow or Dazed creature recovers from it and becomes Enraged
const HX_SD = ["Slow", "Dazed"];
function hxVeins(t, ms, life, n, withered) { const ft = feet(t), veins = [];
  for (let i = 0; i < n; i++) { let x = rnd(-.25, .25), y = 0; const pts = [[x, 0]]; for (let k = 0; k < 6; k++) { x += rnd(-.09, .09); y += rnd(.13, .17); pts.push([x, y]); } veins.push(pts); }
  addP("hit", { x: ft.x, y: ft.y, life, draw: (c, p, u) => { const t0 = u * life, f = hxCl(t0 / ms) * (withered ? .5 : 1), al = (withered && t0 > ms ? 1 - hxCl((t0 - ms) / 250) : 1) * (u > .8 ? (1 - u) / .2 : 1), W = wid(t), H = hgt(t);
    if (al <= 0) return; for (const pts of veins) { const m = (pts.length - 1) * f; c.beginPath(); c.moveTo(p.x + pts[0][0] * W, p.y); for (let j = 1; j <= Math.ceil(m); j++) { const a = pts[j - 1], b = pts[j], g = Math.min(1, m - (j - 1)); c.lineTo(p.x + lerp(a[0], b[0], g) * W, p.y - lerp(a[1], b[1], g) * H); }
      c.strokeStyle = `rgba(200,24,34,${(.45 + .5 * f) * al})`; c.lineWidth = 2.2 * t.s; c.stroke(); c.strokeStyle = `rgba(255,120,110,${.5 * f * al})`; c.lineWidth = .9 * t.s; c.stroke(); } } }); }
def("hx_blight", { who: "hina", boss: "hex", foes: 1, name: "Seething Blight", icon: "ic_seething-blight", tag: "Offensive spell · one Slow or Dazed creature · it recovers from one of them and becomes Enraged",
  intro: "Thin blood-red veins crawl up the target's body from the feet, glowing brighter as they climb. It shudders, then the veins ignite into a black-and-red flare with a burst of steam off the shoulders, and the body flashes red twice as Enraged lands.",
  rules: "The ◆ beat is the flare (the game removes Slow or Dazed and sets Enraged). Pick which status is used up (it only changes the first shudder: Slow = a sluggish sag, Dazed = a wobble). On a miss the veins wither halfway.",
  tune: [TO("res", "Result", HX_HM, 0), TO("used", "Status used up", HX_SD, 0), T("cast", "Cast (ms)", 360, 250, 900, 10), T("crawl", "Veins crawl up (ms)", 520, 250, 1000, 10), T("flare", "Flare (ms)", 520, 250, 1000, 10),
    T("veins", "Veins", 6, 3, 10, 1), T("hold", "Hold after (ms)", 320, 100, 1000, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks red", run: async (C) => { C.r = hxHM(C, hxFoe()); await hxCast(C, { rgb: "220,70,60" }); } },
    { name: "Veins", note: "red veins crawl up from the feet; the target shudders", run: async (C) => { const t = hxFoe(), Cr = tv(C, "crawl"); sfx("Darkness4", .26);
      hxVeins(t, Cr, Cr + tv(C, "flare") + 300, tv(C, "veins"), !C.r.hit);
      if (hxOpt(C, "used") === 0) lean(t, -6, Cr * .6).then(() => lean(t, 0, Cr * .4)).catch(() => {}); else { lean(t, 4, Cr * .3).then(() => lean(t, -4, Cr * .3)).then(() => lean(t, 0, Cr * .3)).catch(() => {}); }
      await wait(Cr * .55); if (C.r.hit) bbShiver(t, Cr * .45).catch(() => {}); await wait(Cr * .45); } },
    { name: "Flare", gate: true, note: "the veins ignite black and red, steam bursts off the shoulders, two red flashes", run: async (C) => { const t = hxFoe(), F = tv(C, "flare"); markGate();
      if (!C.r.hit) { gameNum(t, 0, { kind: "miss" }); await wait(300); return; }
      sfx("Fire2", .4); sfx("Monster2", .3); flash("#3a0004", .22, 20, 140).catch(() => {});
      for (let i = 0; i < nP(C, 14); i++) { const x0 = OX(t) + rnd(-.38, .38) * wid(t), y0 = OY(t) - rnd(.05, .85) * hgt(t), L = rnd(18, 36) * t.s, del = rnd(0, F * .3);
        addP("hit", { x: x0, y: y0, life: F, comp: "source-over", draw: (c, p, u) => { const ms = u * F - del; if (ms < 0) return; const v = ms / (F - del), y = p.y - v * 50 * t.s, k = Math.sin(v * Math.PI), w = 7 * t.s * k;
          c.save(); c.globalCompositeOperation = "lighter"; glow(c, p.x, y, w * 2.4, "220,20,30", .7 * k); c.restore();
          c.fillStyle = `rgba(14,0,4,${.92 * k})`; c.beginPath(); c.moveTo(p.x - w, y); c.quadraticCurveTo(p.x - w * .6, y - L * .6, p.x + Math.sin(v * 7) * 4 * t.s, y - L * k); c.quadraticCurveTo(p.x + w * .6, y - L * .6, p.x + w, y); c.closePath(); c.fill(); } }); }
      const sh = { x: OX(t), y: OY(t) - hgt(t) * .8 }; hxPuff(sh, "230,220,220", nP(C, 10), t.s, { spread: 34, rise: .12, life: 700, a0: .5 });
      flashActor(t, "#ff2a2a", 160).catch(() => {}); hitReact(t, "normal"); statusBeat(t); await wait(240); flashActor(t, "#ff2a2a", 160).catch(() => {}); await wait(F - 240); } },
    { name: "Hold", note: "", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Shadow Mask: can't be picked by multi-target attacks or offensive spells; +2 to stay hidden
def("hx_mask", { who: "hina", boss: "hex", side: "ally", foes: 1, name: "Shadow Mask", icon: "ic_shadow-mask", tag: "Spell · one creature · scene · cannot be targeted by multi-target attacks or offensive spells · +2 to stay hidden",
  intro: "Light bends: a heat-haze shimmer sweeps down over the ally from head to feet, and a translucent dusk-grey veil folds down over them like a hood. The body drops to about 60% opacity with a soft dark outline and stays that way to the end of the move.",
  rules: "The ◆ beat is the veil settling (the game sets Shadow Mask; the buff beat plays). The faded look staying on the token for the scene is the game's job (see port notes).",
  tune: [T("cast", "Cast (ms)", 360, 250, 900, 10), T("sweep", "Haze sweeps down (ms)", 420, 200, 900, 10), T("fold", "Veil folds down (ms)", 320, 150, 700, 10), T("op", "Opacity after (%)", 60, 30, 90, 5),
    T("hold", "Hold after (ms)", 600, 200, 1400, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks grey", run: async (C) => { await hxCast(C, { rgb: "170,166,190" }); const t = hxAlly(); homing("hit", C.mk, head(t), "170,166,190", { ms: 260, arc: 40, r: 4 * t.s }); await wait(180); } },
    { name: "Haze", note: "a heat-haze shimmer sweeps down over the ally", run: async (C) => { const t = hxAlly(), S = tv(C, "sweep"); sfx("SE_manto", .35);
      hxTint(t, (k) => `blur(${1.1 * k}px) brightness(${1 + .08 * k})`, S * .4, S * .3, S * .3);
      addP("hit", { x: OX(t), y: OY(t), life: S, draw: (c, p, u) => { const yb = p.y - hgt(t) * 1.05 + hgt(t) * 1.1 * EASE.sine(u), W = wid(t) * .65;
        for (let j = 0; j < 7; j++) { const y = yb + (j - 3) * 6 * t.s, k = 1 - Math.abs(j - 3) / 4; c.strokeStyle = `rgba(200,196,220,${.35 * k * Math.sin(u * Math.PI)})`; c.lineWidth = 1.5; c.beginPath();
          for (let x = -W; x <= W; x += 6) c[x === -W ? "moveTo" : "lineTo"](p.x + x, y + Math.sin(x / 9 + u * 18 + j) * 2.5 * t.s); c.stroke(); } } }); await wait(S); } },
    { name: "Veil", gate: true, note: "a dusk-grey veil folds down like a hood; the ally fades to ~60% with a dark outline", run: async (C) => { const t = hxAlly(), Fd = tv(C, "fold"), hd = head(t), Wd = wid(t) * .55, Hd = hgt(t) * .62, life = Fd + 600;
      sfx("Evasion1", .35); addP("hit", { x: hd.x, y: hd.y - 22 * t.s, life, comp: "source-over", draw: (c, p, u) => { const ms = u * life, f = EASE.outCubic(hxCl(ms / Fd)), al = ms > Fd ? 1 - hxCl((ms - Fd) / 600) : 1, h = Hd * f;
        c.fillStyle = `rgba(96,90,112,${.42 * al})`; c.strokeStyle = `rgba(40,34,56,${.7 * al})`; c.lineWidth = 2;
        c.beginPath(); c.moveTo(p.x - Wd * .9, p.y + h); c.quadraticCurveTo(p.x - Wd * 1.05, p.y - 8 * t.s, p.x, p.y - 16 * t.s); c.quadraticCurveTo(p.x + Wd * 1.05, p.y - 8 * t.s, p.x + Wd * .9, p.y + h); c.quadraticCurveTo(p.x, p.y + h * .86, p.x - Wd * .9, p.y + h); c.closePath(); c.fill(); c.stroke(); } });
      await wait(Fd); markGate(); hxBuff(t, .2); fadeActor(t, tv(C, "op") / 100, 320).catch(() => {}); if (t.media) t.media.style.filter = "drop-shadow(0 0 1.5px rgba(20,16,30,.95)) drop-shadow(0 0 5px rgba(40,30,60,.55))";
      await wait(320); } },
    { name: "Hold", note: "the ally stays faded", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Transfer Life: one of two willing creatures gives up to 50 HP, the other recovers as much (+2 MIG checks)
const HX_PAIRS = [["zarg", "blanche"], ["blanche", "zarg"], ["hina", "zarg"]];
const hxHeart = (c, x, y, s, rgb, al) => { c.fillStyle = `rgba(${rgb},${al})`; c.beginPath(); c.moveTo(x, y + 4 * s); c.bezierCurveTo(x - 7 * s, y - 1 * s, x - 4 * s, y - 7 * s, x, y - 3 * s); c.bezierCurveTo(x + 4 * s, y - 7 * s, x + 7 * s, y - 1 * s, x, y + 4 * s); c.fill(); };
def("hx_life", { who: "hina", boss: "hex", side: "ally", foes: 2, name: "Transfer Life", icon: "ic_transfer-life", tag: "Spell · two willing creatures · scene · one gives up to 50 HP, the other recovers as much and gets +2 to MIG checks",
  intro: "A thin crimson thread draws itself from the donor's chest to the receiver's in a soft curve. Red heart-motes flow along it; the donor dims and sags a little while the receiver flushes warm red and gets the game's heal, then the thread snaps and fades.",
  rules: "The ◆ beat is the flow starting (the game takes the donor's HP and heals the receiver). On the page the HP shown is the slider; in the game it is the number the player entered.",
  tune: [TO("pair", "Donor → receiver", ["Zarg → Blanche", "Blanche → Zarg", "Hina → Zarg"], 0), T("hp", "HP given (page)", 30, 1, 50, 1), T("cast", "Cast (ms)", 360, 250, 900, 10), T("thread", "Thread draws (ms)", 360, 150, 800, 10),
    T("flow", "Hearts flow (ms)", 640, 300, 1200, 20), T("hold", "Hold after (ms)", 380, 100, 1000, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks crimson", run: async (C) => { const pr = HX_PAIRS[tv(C, "pair")]; C.d = TF_PAGE ? ACT[pr[0]] : moveTarget(0) || WA(); C.v = TF_PAGE ? ACT[pr[1]] : moveTarget(1) || WA();
      await hxCast(C, { rgb: "220,80,100" }); if (C.d !== HX_HINA()) { homing("hit", C.mk, center(C.d), "220,60,90", { ms: 240, arc: 40, r: 4 * C.d.s }); await wait(220); } } },
    { name: "Thread", note: "a crimson thread draws itself from donor to receiver", run: async (C) => { const d = C.d, v = C.v, Th = tv(C, "thread"), F = tv(C, "flow"), a0 = { x: OX(d), y: OY(d) - hgt(d) * .55 }, b0 = { x: OX(v), y: OY(v) - hgt(v) * .55 };
      sfx("Twine", .32); C.at = hxStrand(a0, b0, { drawMs: Th, life: Th + F + 600, rgb: "200,30,60", w: 2.4 * d.s, lift: 70 * d.s, glowRgb: "255,80,110", snapAt: Th + F + 120, comp: "lighter", s: d.s }); await wait(Th); } },
    { name: "Flow", gate: true, note: "heart-motes flow; the donor dims (HP lost), the receiver gets the heal", run: async (C) => { const d = C.d, v = C.v, F = tv(C, "flow"), hp = tv(C, "hp"); markGate(); sfx("Absorb1", .36);
      for (let i = 0; i < nP(C, 10); i++) { const del = i * F * .06; addP("hit", { x: 0, y: 0, life: F * .55 + del, draw: (c, p, u) => { const ms = u * (F * .55 + del) - del; if (ms < 0) return; const q = C.at(EASE.sine(ms / (F * .55))); hxHeart(c, q.x, q.y, d.s * 1.1, "255,90,120", .95); glow(c, q.x, q.y, 9 * d.s, "255,60,90", .5); } }); }
      flashActor(d, "#5a1020", 300).catch(() => {}); lean(d, -5 * d.baseFlip, 260).then(() => lean(d, 0, 500)).catch(() => {}); hxTint(d, (k) => `brightness(${1 - .3 * k}) saturate(${1 - .45 * k})`, 260, F * .6, 400);
      if (TF_PAGE) gameNum(d, hp); await wait(F * .6);
      clip("041_heal_one_1", feet(v), { scale: tokenScaleAt(OY(v)) * .8 }); sfx("Recovery", .34); flashActor(v, "#ff9aa8", 420).catch(() => {}); if (TF_PAGE) gameNum(v, hp, { kind: "gain" }); await wait(F * .4); } },
    { name: "Snap", note: "the thread snaps from the middle and fades", run: async (C) => { await wait(140); sfx("Break", .14); await wait(tv(C, "hold")); } },
  ] });

// ───────── Venomous Weapon: the weapon deals poison; on her own weapon, a free attack in the same action
const hxVenomBall = (pt, s, life, formMs) => addP("hit", { x: pt.x, y: pt.y, life, comp: "source-over", draw: (c, p, u) => { const ms = u * life, g = EASE.outBack ? EASE.outBack(hxCl(ms / formMs)) : hxCl(ms / formMs), al = ms > formMs ? 1 - hxCl((ms - formMs) / (life - formMs)) : 1, r = 11 * s * g, wob = Math.sin(ms / 90) * .12;
  if (r <= 0 || al <= 0) return; c.fillStyle = `rgba(96,48,112,${.95 * al})`; c.beginPath(); c.ellipse(p.x, p.y + (1 - al) * 20 * s, r * (1 + wob), r * (1 - wob), 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = `rgba(160,214,70,${al})`; c.lineWidth = 2; c.stroke(); c.fillStyle = `rgba(200,236,120,${.9 * al})`; c.beginPath(); c.arc(p.x - r * .35, p.y - r * .35 + (1 - al) * 20 * s, r * .25, 0, 7); c.fill(); } });
def("hx_venom", { who: "hina", boss: "hex", foes: 1, name: "Venomous Weapon", icon: "ic_venomous-weapon", tag: "Spell · a willing creature's equipped weapon · scene · its damage becomes poison · own weapon: a free attack",
  intro: "A ball of thick purple-green venom swells over the wielder's weapon hand and drips down onto it; the weapon takes a slow-dripping toxic glow, drops falling and fizzing on the floor. On Hina's own weapon with the free attack, she runs straight in and cuts, green drips trailing off the slash.",
  rules: "The ◆ beat is the venom coating the weapon (the game sets Venomous Weapon; the buff beat plays). With the free attack, the strike is the attack's own hit (its result and damage are the game's).",
  tune: [TO("who", "Whose weapon", ["Hina's own", "An ally's (Zarg)"], 0), TO("atk", "Free attack (own weapon only)", ["No", "Yes"], 1), TW_M(), TO("res", "Attack result", RES_ONE, 0),
    T("cast", "Cast (ms)", 340, 250, 900, 10), T("form", "Venom ball swells (ms)", 380, 150, 800, 10), T("coat", "Drips coat the weapon (ms)", 380, 150, 800, 10), T("dmg", "Attack damage shown (page)", 18, 1, 99, 1), T("hold", "Hold after (ms)", 340, 100, 1000, 20), HX_TPE()],
  beats: [
    { name: "Cast", note: "the hex clock ticks", run: async (C) => { C.own = hxOpt(C, "who") === 0; C.b = C.own ? HX_HINA() : (TF_PAGE ? ACT.zarg : moveTarget(0)) || HX_HINA(); await hxCast(C, { rgb: "170,120,190" }); } },
    { name: "Venom", note: "a purple-green venom ball swells over the weapon hand and drips", run: async (C) => { const b = C.b, a = HX_HINA(), Fm = tv(C, "form"), h = hand(b), bp = { x: h.x, y: h.y - 44 * b.s };
      if (b !== a) { homing("hit", C.mk, bp, HX_BILE, { ms: 280, arc: 50, r: 5 * a.s }); await wait(260); }
      sfx("Liquid", .42); hxVenomBall(bp, b.s, Fm + tv(C, "coat"), Fm); await wait(Fm);
      for (let i = 0; i < 3; i++) (async () => { await wait(i * 90); await fly(bp, { x: h.x + rnd(-5, 5) * b.s, y: h.y }, { ms: 160, draw: (c) => { glow(c, 0, 0, 6 * b.s, HX_BILE, .8); c.globalCompositeOperation = "source-over"; c.fillStyle = "rgba(110,60,130,.95)"; c.beginPath(); c.arc(0, 0, 3 * b.s, 0, 7); c.fill(); } }); })().catch(() => {});
      await wait(220); } },
    { name: "Coat", gate: true, note: "the weapon takes a slow-dripping toxic glow; drops fizz on the floor (buff beat)", run: async (C) => { const b = C.b, Co = tv(C, "coat"); markGate(); sfx("Skill2", .34); hxBuff(b, .2); edgeGlint(b, { ms: Co, rgb: HX_BILE });
      addP("hit", { x: 0, y: 0, life: Co + 500, draw: (c, p, u) => { const h = hand(b), tip = weaponTip(b), al = Math.min(1, u * 4) * (u > .7 ? (1 - u) / .3 : 1);
        for (let i = 0; i < 6; i++) { const v = i / 5, x = lerp(h.x, tip.x, v), y = lerp(h.y, tip.y, v); glow(c, x, y, 12 * b.s, "120,70,140", .55 * al); glow(c, x, y, 6 * b.s, HX_BILE, .7 * al); } } });
      { const h = hand(b), tip = weaponTip(b); for (let i = 0; i < 3; i++) hxDrops(C, { x: lerp(h.x, tip.x, i / 2), y: lerp(h.y, tip.y, i / 2) }, b.s, 1, HX_BILE, OY(b) - 2); }
      flashActor(b, "#b6e070", 300).catch(() => {}); await wait(Co); } },
    { name: "Free attack", note: "own weapon only: a run-up, a cut with green drips trailing (the attack's own hit)", run: async (C) => { if (!C.own || hxOpt(C, "atk") !== 1) { await wait(tv(C, "hold")); return; }
      const a = HX_HINA(), t = hxFoe(), w = bbMelee(C), r = hxRes(C, t); await hxRunTo(a, t, 300); await lean(a, -14 * a.baseFlip, 100); sfx(w.swing, .4); sfx("Liquid", .2); await lean(a, 18 * a.baseFlip, 80);
      const c0 = center(t); slashSheet(c0, -.35, { L: hgt(t) * 1.1, w: 34 * t.s, rgb: HX_BILE, ms: 320 });
      for (let i = 0; i < 5; i++) { const v = i / 4 - .5, x = c0.x + Math.cos(-.35) * v * hgt(t) * 1.1, y = c0.y + Math.sin(-.35) * v * hgt(t) * 1.1; hxDrops(C, { x, y }, t.s, 1, HX_BILE, OY(t) - 2); }
      bbLand(t, r, { ...w, tint: "sepia(1) saturate(4) hue-rotate(40deg)" }, null); if (r.hit) { hxSplat(C, c0, t.s); gameNum(t, tv(C, "dmg"), { element: "poison", crit: r.crit }); }
      await hitstop(60); await wait(240); lean(a, 0, 120).catch(() => {}); await backHome(a, { quiet: true }); await wait(tv(C, "hold")); } },
  ] });

// ───────── Abyss (Heroic): Disease = 50 poison + Poisoned on one creature; Dread = 30 dark to any number, who can't target each other this round
// The Hexer's ultimate (round 2: epic budget). Arc: hex clock opening → push-in + full four-tick clock swell → pull back, the rift tears →
// the rift brews, slow drift in → the strike lands (shake + punch) → mist rolls, the rift seals, the camera drifts home.
// Camera = the engine's FCAM.to (same maths as the Deva form change), clamped with camClamp; moves are sequential, never overlapping.
const HX_ABYSS = ["Disease: one creature · poison + Poisoned", "Dread: any number · dark, bound to each other"];
// a pixelfx clip that plays only the layers it was exported with (some have no back layer) and can loop
function hxPx(key, pt, h, { rate = 1, loop = false, fadeIn = 0, opacity = 1 } = {}) { const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const o = { scale: h / (c.h * .55), rate, loop, fadeIn, opacity }, L = [];
  if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }));
  L.push(clip("px_" + key + "_front", pt, { ...o, z: 3990 })); if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", pt, { ...o, z: 3991, blend: "plus-lighter" }));
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }
// the engine camera, clamped to the scene; awaited by the beats so two moves never fight
const hxCam = (p, ms, ease = EASE.sine) => FCAM.to(camClamp({ x: FCAM.x, y: FCAM.y, z: FCAM.z, r: FCAM.r, ...p }), ms, ease).catch(() => {});
// keep the caster fully in frame (right edge margin, head in, feet above the HUD plate) for a camera focus p at zoom z
function hxKeepCaster(p, z, a) { const m = 40 * a.s, xr = OX(a) + wid(a) * .5 + m, ht = head(a).y - 30 * a.s, ft = OY(a) + 12 * a.s;
  return { ...p, x: Math.max(p.x, xr - W / 2 / z), y: Math.min(Math.max(p.y, ft - .22 * H / z), ht + H / 2 / z) }; }
// the great hex clock behind Hina: the family mark at full size; C.ck (0-4) = sections filled, C.ckA = fade, the eye opens on the fourth
function hxBigClock(C, pt, R, lw = 1) { C.ck = 0; C.ckA = 0; addP("field", { x: pt.x, y: pt.y, life: 30000, draw: (c, p, u) => { if (C.ckDone) { p.dead = true; return; } const al = C.ckA; if (al <= .01) return;
  const ms = u * 30000, rot = -ms / 2600, r = R * (.7 + .3 * al), q = p.follow ? p.follow() : p; c.save(); c.translate(q.x, q.y);
  glow(c, 0, 0, r * 1.9, HX_PLUM, .55 * al); glow(c, 0, 0, r * 1.1, HX_BRUISE, .18 * al * (C.ck / 4));
  for (let i = 0; i < 4; i++) { const f = hxCl(C.ck - i); if (f <= 0) continue; const a0 = rot - Math.PI / 2 + i * Math.PI / 2; c.fillStyle = `rgba(${HX_BILE},${.34 * al})`; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r * .92, a0, a0 + f * Math.PI / 2); c.closePath(); c.fill(); }
  c.strokeStyle = `rgba(${HX_BILE},${.95 * al})`; c.lineWidth = 4 * lw; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = `rgba(${HX_ASH},${.7 * al})`; c.lineWidth = 2 * lw; c.beginPath(); c.arc(0, 0, r * .9, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(0, 0, r * 1.12, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = `rgba(${HX_BILE},${.9 * al})`; c.lineWidth = 3 * lw;
  for (let i = 0; i < 4; i++) { const an = rot + i * Math.PI / 2; c.beginPath(); c.moveTo(Math.cos(an) * r * .36, Math.sin(an) * r * .36); c.lineTo(Math.cos(an) * r * .9, Math.sin(an) * r * .9); c.stroke(); }
  for (let i = 0; i < 8; i++) { const an = -rot * .7 + Math.PI / 8 + i * Math.PI / 4, k = i % 2 ? .8 : 1; c.beginPath(); c.moveTo(Math.cos(an) * r * 1.12, Math.sin(an) * r * 1.12);
    c.quadraticCurveTo(Math.cos(an) * r * (1.12 + .38 * k), Math.sin(an) * r * (1.12 + .38 * k), Math.cos(an + .3) * r * (1.12 + .32 * k), Math.sin(an + .3) * r * (1.12 + .32 * k)); c.stroke(); }
  const eo = EASE.outCubic(hxCl(C.ck - 3)), ew = r * .34, eh = r * .2 * (.15 + .85 * eo); c.strokeStyle = `rgba(${HX_PALE},${.9 * al})`; c.lineWidth = 2.6 * lw;
  c.beginPath(); c.moveTo(-ew, eh * .3); c.quadraticCurveTo(0, -eh * 2, ew, -eh * .3); c.quadraticCurveTo(0, eh * 2, -ew, eh * .3); c.stroke();
  glow(c, 0, 0, r * .16 * (.3 + eo), HX_BILE, .9 * al); c.fillStyle = `rgba(20,10,24,${al})`; c.beginPath(); c.ellipse(0, 0, r * .05, eh * .9 + .1, 0, 0, Math.PI * 2); c.fill(); c.restore(); } }); }
// ash flakes and bile / bruise motes pulled in a slow spiral from far out (the swell)
function hxSwirlIn(pt, s, ms, n, R0, R1) { for (let i = 0; i < n; i++) { const an0 = rnd(0, 6.28), d = rnd(R0, R1) * s, del = rnd(0, ms * .6), life = ms - del, ash = i % 4 === 0, rgb = i % 3 ? HX_BILE : HX_BRUISE, sz = rnd(.8, 1.6);
  addP("hit", { x: pt.x, y: pt.y, life: ms, comp: ash ? "source-over" : "lighter", draw: (c, p, u) => { const v = (u * ms - del) / life; if (v <= 0 || v >= 1) return; const e = EASE.inCubic(v), an = an0 + v * 3.2, rr = d * (1 - e), x = p.x + Math.cos(an) * rr, y = p.y + Math.sin(an) * rr * .75, k = Math.min(1, v * 5);
    if (ash) { c.save(); c.translate(x, y); c.rotate(an * 2); c.fillStyle = `rgba(${HX_ASH},${.85 * k})`; c.fillRect(-4 * s * sz, -2 * s * sz, 8 * s * sz, 4 * s * sz); c.restore(); }
    else { c.strokeStyle = `rgba(${rgb},${.5 * k})`; c.lineWidth = 2 * s; c.beginPath(); c.moveTo(x, y); const pa = an - .25, pr = d * (1 - EASE.inCubic(Math.max(0, v - .06))); c.lineTo(p.x + Math.cos(pa) * pr, p.y + Math.sin(pa) * pr * .75); c.stroke();
      glow(c, x, y, 8 * s * sz, rgb, .8 * k); glow(c, x, y, 2.6 * s * sz, HX_PALE, .9 * k); } } }); } }
// jagged tear lines that race out of the rift once
function hxTearCracks(pt, H, s, n, ms) { for (let i = 0; i < n; i++) { const an = -Math.PI / 2 + rnd(-1.4, 1.4) + (i % 2 ? Math.PI : 0), L = rnd(.35, .75) * H, pts = [[0, 0]];
  for (let j = 1; j <= 6; j++) { const v = j / 6; pts.push([Math.cos(an) * L * v + rnd(-10, 10) * s, Math.sin(an) * L * v + rnd(-10, 10) * s]); }
  addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => { const f = EASE.outCubic(Math.min(1, u * 3)), al = 1 - u, m = Math.max(1, Math.round(f * 6)); c.lineJoin = "round";
    for (const [w, rgb, a0] of [[7 * s, HX_BRUISE, .5], [2.2 * s, HX_PALE, .95]]) { c.strokeStyle = `rgba(${rgb},${a0 * al})`; c.lineWidth = w; c.beginPath(); for (let j = 0; j <= m; j++) c[j ? "lineTo" : "moveTo"](p.x + pts[j][0], p.y + pts[j][1]); c.stroke(); } } }); } }
// the rift: a jagged tear, black inside with a bruised purple-green rim; C.rk = how open (can swell past 1), C.rp moves it, drifting motes inside
function hxRift(C, pt, H, s) { C.rk = 0; addP("hit", { x: pt.x, y: pt.y, life: 30000, comp: "source-over", draw: (c, p, u) => { if (C.rdone) { p.dead = true; return; } const k = C.rk; if (k <= .01) return; const ms = u * 30000, W = 62 * s * k, N = 11;
  const L = [], R = []; for (let i = 0; i <= N; i++) { const v = i / N, y = p.y - H / 2 * Math.min(1, k * 1.15) + H * Math.min(1, k * 1.15) * v, w = W * Math.sin(v * Math.PI) * (i % 2 ? .7 : 1); L.push([p.x - w - (i % 2 ? 5 : -4) * s, y]); R.push([p.x + w + (i % 3 ? 4 : -5) * s, y]); }
  c.save(); c.globalCompositeOperation = "lighter"; glow(c, p.x, p.y, H * .75, HX_BRUISE, .42 * Math.min(1, k)); glow(c, p.x, p.y, H * .4, HX_BILE, .14 * Math.min(1, k)); c.restore();
  c.fillStyle = "rgba(5,3,8,.97)"; c.beginPath(); L.forEach((q, i) => c[i ? "lineTo" : "moveTo"](q[0], q[1])); for (let i = R.length - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]); c.closePath(); c.fill();
  c.save(); c.clip(); c.globalCompositeOperation = "lighter"; for (let i = 0; i < 14; i++) { const v = ((i * .137 + ms / 5200) % 1), an = i * 2.1 + ms / 1800, rr = W * .6 * Math.sin(v * Math.PI);
    glow(c, p.x + Math.cos(an) * rr, p.y - H / 2 + H * v, 7 * s, i % 3 ? HX_BRUISE : HX_BILE, .55 * Math.sin(v * Math.PI)); } c.restore();
  c.save(); c.globalCompositeOperation = "lighter"; c.lineJoin = "round"; c.beginPath(); L.forEach((q, i) => c[i ? "lineTo" : "moveTo"](q[0], q[1])); for (let i = R.length - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]); c.closePath();
  c.strokeStyle = `rgba(${HX_BRUISE},${.9 * Math.min(1, k)})`; c.lineWidth = 9 * s; c.stroke(); c.strokeStyle = `rgba(${HX_BILE},${.85 * Math.min(1, k)})`; c.lineWidth = 2.6 * s; c.stroke(); c.restore(); } }); }
// thick smoke that pours down out of the rift, or rolls out along the floor (vx spread)
function hxSmoke(pt, n, s, { rgb = "36,26,46", spread = 30, vx = .02, vy = .03, life = 1300, r = 16, a0 = .7, layer = "hit" } = {}) { for (let i = 0; i < n; i++) { const dir = rnd(-1, 1);
  addP(layer, { x: pt.x + rnd(-spread, spread) * s, y: pt.y + rnd(-6, 6) * s, vx: dir * vx * rnd(.4, 1.3), vy: vy * rnd(.5, 1.3), drag: .995, life: life * rnd(.7, 1.15), r: rnd(.7, 1.3) * r * s, comp: "source-over",
    draw: (c, p, u) => { const rr = p.r * (1 + u * 1.8), k = Math.sin(Math.min(1, u * 4) * Math.PI / 2) * (1 - u); glow(c, p.x, p.y, rr, rgb, a0 * k); } }); } }
// the sludge maw (Disease): a green-black head of sludge with teeth, mouth opening as it falls
const hxMaw = (s) => (c, p) => { c.globalCompositeOperation = "source-over"; const u = p.t / p.life, jaw = .25 + .65 * Math.sin(u * Math.PI * .9);
  c.rotate(-p.ang); glow(c, 0, 0, 70 * s, HX_BILE, .25); c.fillStyle = "rgba(24,36,14,.97)"; c.beginPath(); c.ellipse(0, 0, 44 * s, 38 * s, 0, 0, Math.PI * 2); c.fill();
  for (let i = 0; i < 7; i++) { const an = -Math.PI * .9 + i * .3; c.beginPath(); c.ellipse(Math.cos(an) * 40 * s, Math.sin(an) * 34 * s - 6 * s, 9 * s, 14 * s, an, 0, Math.PI * 2); c.fill(); }
  c.strokeStyle = `rgba(${HX_BILE},.9)`; c.lineWidth = 3; c.beginPath(); c.ellipse(0, 0, 44 * s, 38 * s, 0, 0, Math.PI * 2); c.stroke();
  glow(c, -18 * s, -14 * s, 7 * s, HX_BILE, .95); glow(c, 18 * s, -14 * s, 7 * s, HX_BILE, .95);
  c.fillStyle = "rgba(4,4,4,.98)"; c.beginPath(); c.ellipse(0, 12 * s, 30 * s, 20 * s * jaw, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = "rgba(214,226,170,.95)";
  for (let i = 0; i < 7; i++) { const x = -24 * s + i * 7 * s; c.beginPath(); c.moveTo(x, 12 * s - 18 * s * jaw); c.lineTo(x + 3.5 * s, 12 * s - 6 * s * jaw); c.lineTo(x + 7 * s, 12 * s - 18 * s * jaw); c.fill(); c.beginPath(); c.moveTo(x, 12 * s + 18 * s * jaw); c.lineTo(x + 3.5 * s, 12 * s + 6 * s * jaw); c.lineTo(x + 7 * s, 12 * s + 18 * s * jaw); c.fill(); } };
def("hx_abyss", { who: "hina", boss: "hex", foes: 3, name: "Abyss", icon: "ic_abyss", tag: "Heroic spell · 50 MP · Disease: one creature, 50 poison + Poisoned · or Dread: any number, 30 dark each and they can't target each other this round · ignores Resistances and Immunities",
  intro: "The Hexer's ultimate. The hex clock opens as always, then the camera pushes in on Hina: she rises a little while a great hex clock swells behind her and fills all four sections, ash and bile motes spiralling in, the stage sinking into darkness. She thrusts her hand up, the camera pulls back and a huge jagged rift tears open over the field, black inside with a bruised purple-green rim; it swells and pours smoke as the camera drifts in. Disease: a huge sludge maw crashes onto the one target in a poison eruption. Dread: black chains whip out to every chosen creature and bind them to each other, and they all lurch as the dark lands. Mist rolls over the floor, the rift collapses with a thud and the camera drifts home.",
  rules: "The ◆ beat is the sludge crash (Disease) or the lurch once the chains bind (Dread): the damage lands there, plus Poisoned for Disease. 'Dread targets' is how many are chained. Camera sliders: push-in zoom on Hina, reveal zoom + lift, slow drift, landing punch; shake + VFX scale + particle density are all tunable.",
  tune: [TO("opt", "Option", HX_ABYSS, 0), T("n", "Dread targets", 3, 1, 3, 1),
    T("cast", "Cast (ms)", 420, 250, 900, 10), T("swell", "Swell: clock fills, motes spiral in (ms)", 1700, 800, 3000, 50), T("pull", "Camera pulls back (ms)", 520, 250, 1200, 10), T("tear", "Rift tears open (ms)", 560, 250, 1200, 10),
    T("brew", "Rift brews, smoke pours (ms)", 900, 300, 2000, 50), T("strike", "Maw falls / chains fly (ms)", 440, 200, 900, 10), T("after", "Aftermath: mist rolls, rift seals, camera home (ms)", 1200, 500, 2500, 50), T("hold", "Hold after (ms)", 400, 100, 1200, 20),
    T("zIn", "Camera push-in on Hina (zoom x100)", 150, 100, 220, 5), T("tilt", "Camera tilt on the push-in (deg)", 2, 0, 6, .5), T("zWide", "Reveal zoom (x100)", 100, 85, 140, 5), T("lift", "Reveal lifts the view up (px)", 70, 0, 240, 10),
    T("zDrift", "Slow drift in while the rift brews (%)", 112, 100, 140, 1), T("punch", "Landing camera punch (%)", 116, 100, 140, 1),
    T("shkTear", "Rift tear shake (px)", 10, 0, 30, 1), T("shk", "Landing shake (px)", 22, 0, 40, 1), T("rum", "Rumble during the swell (px)", 3, 0, 8, 1), T("chroma", "Landing colour split (px)", 6, 0, 14, 1),
    T("dim", "Stage dim (%)", 72, 30, 95, 1), T("size", "Rift size (%)", 175, 80, 260, 5), T("clock", "Great hex clock size (%)", 100, 50, 180, 5), T("vfx", "VFX scale (%)", 150, 70, 250, 5), T("maw", "Sludge maw size (% · scales with the rift)", 100, 40, 180, 5), T("rise", "Hina rises (px)", 22, 0, 60, 2),
    T("dmgP", "Disease damage shown (page)", 50, 1, 99, 1), T("dmgD", "Dread damage shown (page)", 30, 1, 99, 1), HX_TPE()],
  beats: [
    { name: "Cast", note: "the family opening: the hex clock ticks at her hand while the camera pushes in on Hina", run: async (C) => { const a = HX_HINA(), c = center(a);
      C.dis = hxOpt(C, "opt") === 0; C.L = C.dis ? [hxFoe()] : (TF_PAGE ? foeList().slice(0, tv(C, "n")) : TARGETS); C.rdone = false; C.ckDone = false; C.V = tv(C, "vfx") / 100;
      fdim(.35, tv(C, "cast"), "#05060a").catch(() => {}); hxCam({ x: c.x, y: c.y - 10 * a.s, z: tv(C, "zIn") / 100, r: -tv(C, "tilt") * face(a) }, tv(C, "cast"), EASE.sine);
      await hxCast(C, { snd: "Darkness2" }); } },
    { name: "Swell", note: "she rises, the great hex clock fills all four sections behind her, motes spiral in, the stage sinks into dark, a slow drift closer", run: async (C) => { const a = HX_HINA(), Sw = tv(C, "swell"), V = C.V, c = center(a), R = 92 * a.s * tv(C, "clock") / 100;
      sfx("Darkness5", .3); sfx("Magic4", .22); rumble(true, tv(C, "rum")); vignette(.55, Sw).catch(() => {}); fdim(tv(C, "dim") / 100 * .85, Sw, "#05060a").catch(() => {});
      hxBigClock(C, { x: c.x, y: c.y - tv(C, "rise") * .5 }, R); tween(320, EASE.outCubic, (u) => C.ckA = u).catch(() => {});
      C.aura = hxPx("dark_aura_big", feet(a), hgt(a) * 1.25 * V, { loop: true, fadeIn: 300, opacity: .9 });
      liftTo(a, tv(C, "rise") * a.s, Sw * .8, EASE.sine).catch(() => {}); lean(a, -5 * a.baseFlip, Sw * .5).catch(() => {});
      hxSwirlIn(hand(a), a.s, Sw, nP(C, 54), 150, 330); for (let i = 0; i < nP(C, 22); i++) ember("field", OX(a) + rnd(-120, 120) * a.s, OY(a) - rnd(0, 30) * a.s, i % 3 ? HX_BILE : HX_BRUISE, { life: rnd(1400, 2400) });
      hxCam({ z: tv(C, "zIn") / 100 * 1.07 }, Sw, EASE.sine);
      for (let i = 1; i <= 4; i++) { await wait(Sw / 4 - 160); sfx("System_Tick", .3 + i * .04); if (i === 4) { sfx("Bell1", .34); flashActor(a, "#bcd77c", 500).catch(() => {}); }
        await tween(160, EASE.outCubic, (u) => C.ck = i - 1 + u); } } },
    { name: "Release", note: "she thrusts her hand up; the camera pulls back to reveal a huge rift tearing open over the field", run: async (C) => { const a = HX_HINA(), V = C.V, Tr = tv(C, "tear"), k = tv(C, "size") / 100;
      const xs = C.L.map((t) => OX(t)), top = Math.min(...C.L.map((t) => head(t).y)); C.rH = 170 * a.s * k; C.rp = { x: xs.reduce((s, x) => s + x, 0) / xs.length, y: top - 10 * a.s - C.rH * .42 };
      sfx("Absorb2", .3); lean(a, 9 * a.baseFlip, 120).catch(() => {}); flash("#c8e08a", .22, 30, 220).catch(() => {});
      const h = hand(a); hxStrand(h, { x: h.x, y: h.y - 140 * a.s }, { drawMs: 140, life: 420, rgb: HX_PALE, glowRgb: HX_BILE, w: 3 * a.s, lift: 0 });
      C.ckDone = true; C.aura && C.aura.stop(300); hxPx("dark_implosion", hand(a), hgt(a) * .6 * V, { rate: 1.8 });
      fdim(tv(C, "dim") / 100, tv(C, "pull"), "#05060a").catch(() => {});
      await hxCam(hxKeepCaster({ x: lerp(W / 2, C.rp.x, .35), y: H / 2 - tv(C, "lift"), z: tv(C, "zWide") / 100, r: 0 }, tv(C, "zWide") / 100, a), tv(C, "pull"), EASE.quad);
      sfx("Bell1", .3); sfx("Darkness4", .4); sfx("Collapse3", .3); shake(tv(C, "shkTear"), 380).catch(() => {}); flash("#1a0a24", .35, 20, 200).catch(() => {});
      hxRift(C, C.rp, C.rH, a.s * k); hxTearCracks(C.rp, C.rH, a.s * k * .8, nP(C, 9), 520);
      C.ecl = hxPx("dark_rahu_eclipse", { x: C.rp.x, y: C.rp.y }, C.rH * .9 * V / 1.5, { rate: 1.4, opacity: .85 });
      await tween(Tr, EASE.outCubic, (u) => C.rk = u); } },
    { name: "Brew", note: "the rift swells and pours smoke, debris is sucked up into it, a roar inside; the camera drifts slowly in", run: async (C) => { const a = HX_HINA(), Br = tv(C, "brew"), t0 = C.L[0], V = C.V;
      sfx("Monster2", .34); sfx("Wind7", .26); rumble(true, tv(C, "rum") + 1); const z0 = FCAM.z, tc = C.dis ? center(t0) : { x: C.rp.x, y: (C.rp.y + center(t0).y) / 2 };
      const zd = z0 * tv(C, "zDrift") / 100, cam = hxCam(hxKeepCaster({ x: lerp(FCAM.x, tc.x, .45), y: lerp(FCAM.y, (C.rp.y + tc.y) / 2, .4), z: zd }, zd * tv(C, "punch") / 100, a), Br + tv(C, "strike") * .85, EASE.sine);
      tween(Br, EASE.sine, (u) => C.rk = 1 + .14 * Math.sin(u * Math.PI)).catch(() => {});
      const bot = { x: C.rp.x, y: C.rp.y + C.rH * .4 }; hxSmoke(bot, nP(C, 26), a.s * V, { rgb: "34,24,44", spread: 34, vx: .02, vy: .05, life: Br + 700, r: 20, a0: .75 });
      for (const t of C.L) { const f = feet(t); hxSwirlIn({ x: C.rp.x, y: C.rp.y }, a.s, Br, nP(C, 10), 120, 220); dustBurst(f, { n: nP(C, 8), s: t.s }); }
      for (let i = 0; i < nP(C, 26); i++) { const x0 = C.rp.x + rnd(-260, 260) * a.s, y0 = OY(t0) - rnd(0, 20), del = rnd(0, Br * .6), rgb = i % 3 ? HX_ASH : HX_BRUISE;
        addP("hit", { x: x0, y: y0, life: Br, draw: (c, p, u) => { const v = (u * Br - del) / (Br - del); if (v <= 0 || v >= 1) return; const e = EASE.inCubic(v), x = lerp(p.x, C.rp.x, e), y = lerp(p.y, C.rp.y, e);
          if (i % 3) { c.globalCompositeOperation = "source-over"; c.fillStyle = `rgba(${rgb},${.9 * (1 - v * .4)})`; c.fillRect(x - 3, y - 3, 6 * a.s, 5 * a.s); } else glow(c, x, y, 7 * a.s, rgb, .8); } }); }
      await wait(Br); } },
    { name: "Strike", gate: true, note: "Disease: the sludge maw crashes in a poison eruption · Dread: chains to each, then to each other, the lurch · shake + camera punch", run: async (C) => { const S = tv(C, "strike"), a = HX_HINA(), V = C.V;
      const punch = async () => { const z = FCAM.z; await hxCam({ z: z * tv(C, "punch") / 100 }, 110, EASE.outCubic); await hxCam({ z }, 420, EASE.sine); };
      if (C.dis) { const t = C.L[0], s = t.s * 2.7 * (V / 1.5) * (tv(C, "size") / 175) * (tv(C, "maw") / 100), from = { x: C.rp.x, y: C.rp.y + C.rH * .25 }; sfx("Monster2", .4); sfx("Darkness5", .3);
        for (let i = 0; i < nP(C, 10); i++) (async () => { await wait(rnd(0, S * .7)); hxDrops(C, { x: lerp(from.x, center(t).x, rnd(.2, .8)) + rnd(-20, 20) * s, y: lerp(from.y, center(t).y, rnd(.1, .6)) }, t.s, 1, HX_BILE, OY(t) - 2); })().catch(() => {});
        await fly(from, center(t), { ms: S, ease: EASE.inCubic, draw: hxMaw(s) });
        markGate(); rumble(false); sfx("Explosion2", .5); sfx("Earth4", .4); sfx("Liquid", .34); shake(tv(C, "shk"), 560).catch(() => {}); flash("#0d1a06", .4, 20, 200).catch(() => {}); chroma(tv(C, "chroma"), 260); punch().catch(() => {});
        const f = feet(t), c0 = center(t);
        tfStopAfter(hxPx("dark_eruption", f, hgt(t) * 1.3 * V, { rate: 1.2 }), 1300, 300); tfStopAfter(bbFx("nox_puddle", f, t, 1.1 * V, { rate: 1.3 }), 1500, 400); tfStopAfter(bbFx("nox_acid", f, t, 1.0 * V, { rate: 1.3 }), 1000, 300);
        tfStopAfter(bbFx("nox_miasma", f, t, 1.0 * V, { rate: 1.1 }), 1700, 500); tfStopAfter(hxPx("mu_hit_poison", c0, hgt(t) * .7 * V, { rate: 1 }), 600, 200);
        clip("059_poison", c0, { scale: t.s * 1.1 * V }); impactRays(c0, nP(C, 18), 24 * t.s, 360 * t.s * V / 1.5, 380, HX_BILE);
        ring(f, { rgb: HX_BILE, r0: 24 * t.s, r1: 380 * t.s * V / 1.5, ms: 700, w: 8, s: 1 }); (async () => { await wait(110); ring(f, { rgb: HX_BRUISE, r0: 16 * t.s, r1: 300 * t.s * V / 1.5, ms: 640, w: 4, s: 1 }); })().catch(() => {});
        for (let i = 0; i < 3; i++) hxSplat(C, { x: c0.x + rnd(-30, 30) * t.s, y: c0.y + rnd(-30, 30) * t.s }, t.s * 1.4);
        flashActor(t, "#9ccf3a", 420).catch(() => {}); hitReact(t, "strong"); gameNum(t, tv(C, "dmgP"), { element: "poison" }); statusBeat(t); C.rk = .8; await wait(560); return; }
      sfx("Twine", .44); sfx("Darkness5", .3); const from = { x: C.rp.x, y: C.rp.y + C.rH * .2 }, life = S + 1500, cs = 1.5 * V / 1.5;
      C.L.forEach((t) => hxStrand(from, center(t), { drawMs: S, life, chain: true, rgb: "150,130,170", glowRgb: HX_BRUISE, lift: -30 * t.s, wig: 10 * t.s, s: t.s * cs }));
      await wait(S); if (C.L.length > 1) { sfx("Twine", .36); const pairs = C.L.length > 2 ? C.L.map((t, i) => [t, C.L[(i + 1) % C.L.length]]) : [[C.L[0], C.L[1]]];
        pairs.forEach(([x, y]) => hxStrand(center(x), center(y), { drawMs: 220, life: 1300, chain: true, rgb: "130,180,90", glowRgb: HX_BILE, lift: 24 * x.s, s: x.s * cs })); await wait(240); }
      markGate(); rumble(false); sfx("Darkness4", .46); sfx("Blow1", .34); sfx("Explosion2", .3); shake(tv(C, "shk") * .8, 480).catch(() => {}); flash("#1a0a24", .4, 20, 200).catch(() => {}); chroma(tv(C, "chroma"), 240); punch().catch(() => {});
      for (const t of C.L) { tfStopAfter(hxPx("dark_burst", feet(t), hgt(t) * 1.1 * V, { rate: 1.4 }), 1100, 300); clip("101_darkness_one_1", center(t), { scale: t.s * V * .8 }); impactRays(center(t), nP(C, 10), 18 * t.s, 220 * t.s * V / 1.5, 320, HX_BRUISE);
        flashActor(t, "#6a3a80", 360).catch(() => {}); hitReact(t, "strong"); gameNum(t, tv(C, "dmgD"), { element: "dark" }); slide(t, face(t) * -16 * t.s, 120, t.dy).then(() => slide(t, 0, 280, t.dy)).catch(() => {}); }
      C.rk = .8; await wait(560); } },
    { name: "Aftermath", note: "mist rolls over the floor, the rift collapses with a thud, Hina settles, the camera drifts home and the dark lifts", run: async (C) => { const a = HX_HINA(), Af = tv(C, "after"), V = C.V;
      for (const t of C.L) { const f = feet(t), mrgb = C.dis ? HX_BILE : HX_BRUISE; tfStopAfter(hxPx("dark_smoke", f, hgt(t) * (C.dis ? 1.1 : .8) * V, { rate: 1.2, opacity: .9 }), Af * .9, 400);
        hxPuff(f, mrgb, nP(C, C.dis ? 22 : 10), t.s * V, { spread: 70, rise: .012, life: Af + 300, a0: .32 });
        hxSmoke(f, nP(C, 24), t.s * V, { rgb: C.dis ? "60,80,24" : "46,28,60", spread: 50, vx: .11, vy: -.006, life: Af + 400, r: 22, a0: .8, layer: "field" }); }
      await wait(Af * .3); sfx("Collapse3", .28); sfx("Blow1", .34); sfx("Hammer", .14); C.ecl && C.ecl.stop(260); hxPx("dark_implosion", C.rp, C.rH * .7 * V / 1.5, { rate: 1.5 });
      hxSwirlIn(C.rp, tv(C, "size") / 100, 420, nP(C, 18), 60, 130); await tween(320, EASE.inCubic, (u) => C.rk = .8 * (1 - u)); C.rdone = true; shake(7, 240).catch(() => {}); flash("#000", .22, 20, 160).catch(() => {});
      await wait(Af * .15); const back = Af * .7; liftTo(a, 0, back * .8, EASE.sine).catch(() => {}); lean(a, 0, 300).catch(() => {}); vignette(0, back).catch(() => {}); fdim(0, back).catch(() => {});
      await hxCam({ x: W / 2, y: H / 2, z: 1, r: 0 }, back, EASE.sine); await wait(tv(C, "hold")); } },
  ] });

// ───────── Contagion (Heroic, optional small cue): when your action gives a status, one extra creature of your choice gets it too
def("hx_contagion", { who: "hina", boss: "hex", foes: 2, name: "Contagion (optional cue)", icon: "ic_contagion", tag: "Heroic · passive cue, optional · your action inflicts a status: one more creature of your choice suffers it",
  intro: "Optional small cue, played by the game right after the status lands. A tiny hex mark flickers over the creature that just got the status, and a green spore hops off it in a short arc onto the extra creature, which takes the same status with a puff.",
  rules: "The ◆ beat is the spore landing (the game copies the status to the extra creature). No cast: it rides on the action that gave the status.",
  tune: [T("hop", "Spore hop (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 360, 100, 1000, 20), HX_TPE()],
  beats: [
    ...ccSI("the first target gets a status", async (C) => { statusBeat(ORC); sfx("Down2", .2); await wait(500); }),
    { name: "Hop", note: "a hex mark flickers over the first creature, a green spore hops to the extra one", run: async (C) => { const a = TF_PAGE ? ORC : moveTarget(0) || ORC, b = (TF_PAGE ? ACT.orcB : moveTarget(1)) || ORC, H = tv(C, "hop");
      hxMark({ x: OX(a), y: head(a).y - 26 * a.s }, 14 * a.s, H + 200); sfx("Pollen", .32); C.b = b;
      await fly(head(a), head(b), { ms: H, arc: 80 * a.s, draw: (c) => { glow(c, 0, 0, 14 * a.s, HX_BILE, .7); glow(c, 0, 0, 4 * a.s, HX_PALE, 1); } }); } },
    { name: "Catch", gate: true, note: "the spore lands: the same status on the extra creature", run: async (C) => { const b = C.b; markGate(); sfx("Poison", .3); hxPuff(head(b), HX_BILE, nP(C, 8), b.s, { spread: 16, rise: .04, life: 700 }); flashActor(b, "#c8e85a", 260).catch(() => {}); statusBeat(b); await wait(tv(C, "hold")); } },
  ] });

// ───────── Lethal Dosage (Heroic, optional small cue): your poison/dark damage drops a creature to 0 → every other enemy takes 10 / 15 / 20 poison
def("hx_lethal", { who: "hina", boss: "hex", foes: 3, name: "Lethal Dosage (optional cue)", icon: "ic_lethal-dosage", tag: "Heroic · passive cue, optional · your poison or dark damage drops a creature to 0 HP: every other enemy takes 10 poison (15 at Lv 20, 20 at Lv 40); it can chain",
  intro: "Optional small cue, played by the game when the creature falls. A sickly green ring bursts out of the fallen body along the floor with a puff of poison, and every other enemy flinches as it passes under them.",
  rules: "The ◆ beat is the ring reaching the other enemies (the game deals the splash). A chain plays the cue again from the next creature that falls.",
  tune: [TO("lvl", "Hexer level", ["Below 20 · 10", "20+ · 15", "40+ · 20"], 0), T("ring", "Ring spreads (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 400, 100, 1000, 20), HX_TPE()],
  beats: [
    ...ccSI("the killing poison hit", async (C) => { const t = ORC; clip("059_poison", center(t), { scale: t.s * .8 }); hitReact(t, "strong"); gameNum(t, 24, { element: "poison" }); await wait(380); fadeActor(t, .35, 300).catch(() => {}); await wait(260); }),
    { name: "Burst", note: "a green poison ring bursts out of the fallen creature", run: async (C) => { const t = TF_PAGE ? ORC : moveTarget(0) || ORC, R = tv(C, "ring"); sfx("Poison", .4); sfx("Explosion2", .16);
      hxMark({ x: OX(t), y: head(t).y - 10 * t.s }, 16 * t.s, R + 200); ring(feet(t), { rgb: HX_BILE, r0: 20 * t.s, r1: 320 * t.s, ms: R + 120, w: 6, s: 1 }); (async () => { await wait(90); ring(feet(t), { rgb: "120,170,50", r0: 14 * t.s, r1: 260 * t.s, ms: R + 80, w: 3, s: 1 }); })().catch(() => {});
      hxPuff(center(t), HX_BILE, nP(C, 10), t.s, { spread: 26, rise: .05, life: 900, a0: .5 }); await wait(R * .7); } },
    { name: "Splash", gate: true, note: "every other enemy flinches as the ring passes (the splash damage)", run: async (C) => { const fallen = TF_PAGE ? ORC : moveTarget(0); markGate(); const rest = TF_PAGE ? [ACT.orcB, ACT.orcC].filter(Boolean) : tfFoes().filter((x) => x !== fallen);
      for (const o of rest) { hxSplat(C, center(o), o.s); flashActor(o, "#c8e85a", 240).catch(() => {}); hitReact(o, "normal"); gameNum(o, [10, 15, 20][tv(C, "lvl")], { element: "poison" }); await wait(50); }
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Encroaching Hex (passive): pay 10 HP on an arcane attack / offensive spell to fill one section of the Hex Clock (4);
// at the start of her turn spend up to 5 × filled MP: each 5 MP = SL × 2 dark or poison damage to a creature she can see (a different
// one and element per instance). The clock does NOT empty after a burst; it resets each scene.
// Review r3: fill = a simple line of dark-magic motes rising up Hina (no clock); burst = a dark eruption from beneath the target's feet,
// once per instance (poison instances tinted bile green).
// TF_GAME fields the game would pass (else the page sliders):
//   fill:  none (the HP cost number is the game's own, billed by adjust_cost).
//   burst: hexMp = MP spent (the number is the game's own);
//          hexHits = [{ target: <actor on the stage>, element: "dark" | "poison", amount: <damage> }, ...] one per instance, in pick order.
const HX_EL = ["Dark", "Poison"], HX_VIO = "150,90,190";
// the eruption geyser: pixelfx fu/hex-geyser (a short flame-pillar remix), exported violet (pxfx_hex_geyser_dark) and bile green
// (pxfx_hex_geyser_poison). Back layer under the battler, front + light over it; the clip stands on the ground point ft (its origin is
// the column foot). Width: the column (~30% of the clip width) is W px wide; height: squashed / stretched (sy) so the column is H px tall.
// Its own cracks + flash play in the first 0.1 s (start it with the sigil); stopped with a fade after life ms.
function hxGeyser(ft, W, H, dark, life) { const key = dark ? "hex_geyser_dark" : "hex_geyser_poison", c = M.clips["px_" + key + "_front"]; if (!c) return;
  const k = W / .3 / c.w, o = { scale: k / .55, sy: hxCl(H / (c.h * k * .6), .5, 2.5) }, L = [];
  if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", ft, { ...o, parent: $("fground") }));
  L.push(clip("px_" + key + "_front", ft, { ...o, z: 3990 })); if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", ft, { ...o, z: 3991, blend: "plus-lighter" }));
  tfStopAfter({ stop: (ms) => Promise.all(L.map((l) => l.stop(ms))) }, life, 260); }
// motes rising in a loose column from y0 to y1 at x (dark ones drawn over, light ones added); ms = the whole rise
function hxRiseMotes(x, y0, y1, s, n, ms, { rgb = HX_VIO, spread = 14, dark = true } = {}) { for (let i = 0; i < n; i++) { const del = rnd(0, ms * .55), life = ms - del, dx = rnd(-spread, spread) * s, sw = rnd(4, 9) * s, ph = rnd(0, 6.28), k = i % 3 === 0 && dark, sz = rnd(.7, 1.4);
  addP("hit", { x, y: y0, life: ms, comp: k ? "source-over" : "lighter", draw: (c, p, u) => { const v = (u * ms - del) / life; if (v <= 0 || v >= 1) return; const e = EASE.outCubic(v), y = lerp(y0, y1, e) - rnd(0, 0), xx = p.x + dx * (1 - v * .4) + Math.sin(ph + v * 7) * sw, al = Math.sin(v * Math.PI);
    if (k) glow(c, xx, y, 7 * s * sz, "30,14,44", .75 * al); else { glow(c, xx, y, 6 * s * sz, rgb, .8 * al); glow(c, xx, y, 2 * s * sz, HX_PALE, .8 * al); } } }); } }
// a thin wisp that curls up (a ribbon of smoke along a rising sine)
function hxWisp(x, y0, y1, s, ms, rgb) { const ph = rnd(0, 6.28), amp = rnd(6, 12) * s, dir = rnd(0, 1) < .5 ? -1 : 1;
  addP("hit", { x, y: y0, life: ms, comp: "lighter", draw: (c, p, u) => { const head = EASE.outCubic(Math.min(1, u * 1.3)), tail = Math.max(0, u * 1.3 - .3), al = 1 - u * .6; if (head <= tail) return;
    c.strokeStyle = `rgba(${rgb},${.5 * al})`; c.lineWidth = 2.2 * s; c.lineCap = "round"; c.beginPath();
    for (let i = 0; i <= 16; i++) { const v = tail + (head - tail) * i / 16, y = lerp(y0, y1, v), xx = p.x + dir * Math.sin(ph + v * 9) * amp * v; c[i ? "lineTo" : "moveTo"](xx, y); } c.stroke(); } }); }
// the ground sigil under a creature: a flat ring + a few cracks that flash, then fade
function hxSigil(ft, s, ms, rgb) { const cr = Array.from({ length: 6 }, (_, i) => ({ an: i * Math.PI / 3 + rnd(-.3, .3), L: rnd(26, 40) * s }));
  addP("field", { x: ft.x, y: ft.y, life: ms, draw: (c, p, u) => { const g = EASE.outCubic(Math.min(1, u * 4)), al = u < .25 ? g : 1 - (u - .25) / .75, R = 30 * s * (.6 + .4 * g);
    c.save(); c.translate(p.x, p.y); c.scale(1, .32); glow(c, 0, 0, R * 1.5, rgb, .45 * al);
    c.strokeStyle = `rgba(${rgb},${.95 * al})`; c.lineWidth = 3 * s; c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke(); c.lineWidth = 1.5 * s; c.beginPath(); c.arc(0, 0, R * .7, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(${HX_PALE},${.8 * al})`; c.lineWidth = 2 * s; for (const k of cr) { c.beginPath(); c.moveTo(Math.cos(k.an) * R * .4, Math.sin(k.an) * R * .4); c.lineTo(Math.cos(k.an + .15) * k.L * .7, Math.sin(k.an + .15) * k.L * .7); c.lineTo(Math.cos(k.an) * k.L * g, Math.sin(k.an) * k.L * g); c.stroke(); }
    c.restore(); } }); }

def("hx_hexfill", { who: "hina", boss: "hex", foes: 1, name: "Encroaching Hex · fill", icon: "ic_encroaching-hex", tag: "Passive · when you attack with an arcane weapon or cast an offensive spell, you may pay 10 HP to fill one section of your Hex Clock (4 sections, empty each scene)",
  intro: "A short cue riding on Hina's attack or spell. She pays the 10 HP (her -10), and a thin line of dark-magic motes, violet and black with a few curling wisps, rises up her body from the floor and drifts off past her head.",
  rules: "The ◆ beat is the HP cost landing (her -10); the rising line is the clock filling. The stand-in before it is her attack.",
  tune: [T("rise", "Motes rise (ms)", 700, 400, 1200, 20), T("height", "Rise height (% of her height)", 140, 80, 220, 5), T("width", "Column width (px)", 12, 4, 30, 1), T("motes", "Motes", 26, 6, 50, 1), T("line", "Faint line glow (%)", 40, 0, 100, 5),
    T("wisps", "Wisps", 3, 0, 6, 1), T("hold", "Hold after (ms)", 160, 0, 600, 20), T("hp", "HP paid (page)", 10, 1, 20, 1), HX_TPE()],
  beats: [
    ...ccSI("her offensive spell lands", async (C) => { const a = HX_HINA(), t = ORC; sfx("Darkness1", .26); flashActor(a, "#bcd77c", 300).catch(() => {}); await wait(320); clip("101_darkness_one_1", center(t), { scale: t.s * .7 }); sfx("Darkness4", .3); hitReact(t, "normal"); gameNum(t, 18, { element: "dark" }); await wait(420); }),
    { name: "Cost", gate: true, note: "she pays 10 HP: -10 on her, a dark flicker over her", run: async (C) => { const a = HX_HINA(); markGate(); sfx("Absorb1", .24); gameNum(a, tv(C, "hp"), { kind: "spend" });
      flashActor(a, "#5a2a70", 260).catch(() => {}); lean(a, -3 * a.baseFlip, 140).then(() => lean(a, 0, 260)).catch(() => {}); await wait(120); } },
    { name: "Rise", note: "a line of violet-black motes and a few wisps rises up her body from the floor and past her head; one soft tick", run: async (C) => { const a = HX_HINA(), R = tv(C, "rise"), y0 = OY(a) - 4 * a.s, y1 = OY(a) - hgt(a) * tv(C, "height") / 100, s = a.s;
      sfx("System_Tick", .26); sfx("Darkness1", .12); const LG = tv(C, "line") / 100, X = OX(a);
      addP("hit", { x: X, y: y0, life: R, comp: "lighter", draw: (c, p, u) => { const hd = lerp(y0, y1, EASE.outCubic(Math.min(1, u * 1.4))), tl = lerp(y0, y1, EASE.inCubic(u)), al = LG * Math.sin(u * Math.PI); if (hd >= tl) return;
        const g = c.createLinearGradient(0, tl, 0, hd); g.addColorStop(0, `rgba(${HX_BRUISE},0)`); g.addColorStop(.5, `rgba(${HX_VIO},${al})`); g.addColorStop(1, `rgba(${HX_PALE},${al * .8})`);
        c.strokeStyle = g; c.lineWidth = 5 * s; c.lineCap = "round"; c.beginPath(); c.moveTo(X, tl); c.lineTo(X, hd); c.stroke(); } });
      hxRiseMotes(OX(a), y0, y1, s, nP(C, tv(C, "motes")), R, { spread: tv(C, "width") });
      for (let i = 0; i < tv(C, "wisps"); i++) (async () => { await wait(i * R * .15); hxWisp(OX(a) + rnd(-.6, .6) * tv(C, "width") * s, y0, y1, s, R * .8, i % 2 ? HX_BRUISE : HX_VIO); })().catch(() => {});
      await wait(R); await wait(tv(C, "hold")); } },
  ] });

def("hx_hexburst", { who: "hina", boss: "hex", foes: 3, name: "Encroaching Hex · turn-start burst", icon: "ic_encroaching-hex", tag: "Passive · at the start of your turn spend up to 5 × filled sections MP: each 5 MP deals SL × 2 dark or poison damage to a creature you can see (a different one each time); the clock does not empty",
  intro: "At the start of Hina's turn she spends the MP (the number on her) with a short dark pulse. Then dark magic erupts from beneath the targets' feet, once per instance, one after another: a sigil and cracks flash on the floor and a violet-black spout bursts up through the creature (bile green for a Poison instance), with its number and a jolt. Two instances on the same foe erupt on it twice.",
  rules: "The ◆ beat is the first eruption (the first number); the rest follow in rhythm. 'Instances' = MP spent / 5 (at most the filled sections, at most 4). Each instance has its own Dark / Poison pick; targets cycle over 'Foes hit'.",
  tune: [T("inst", "Instances (5 MP each)", 3, 1, 4, 1), T("n", "Foes hit (instances cycle over them)", 3, 1, 3, 1),
    TO("e1", "Instance 1", HX_EL, 0), TO("e2", "Instance 2", HX_EL, 1), TO("e3", "Instance 3", HX_EL, 0), TO("e4", "Instance 4", HX_EL, 1),
    T("pulse", "MP spend pulse on Hina (ms)", 380, 150, 800, 10), T("gap", "Gap between eruptions (ms)", 200, 100, 400, 10), T("sigil", "Sigil flash before the spout (ms)", 130, 40, 300, 10), T("spout", "Spout life (ms)", 620, 300, 1200, 20), T("wide", "Geyser width (% of body width)", 100, 40, 200, 5),
    T("size", "Eruption height (% of the target)", 150, 70, 260, 5), T("motes", "Motes per eruption", 12, 0, 30, 1), T("jolt", "Target jolt (px)", 7, 0, 20, 1), T("hold", "Hold after (ms)", 500, 150, 1200, 20),
    T("dmg", "Damage per instance (page; SL × 2)", 6, 1, 20, 1), HX_TPE()],
  beats: [
    { name: "Spend", note: "she spends the MP (5 per instance, the number on her); a short dark pulse rises off her", run: async (C) => { const a = HX_HINA(), P = tv(C, "pulse");
      const hits = !TF_PAGE && TF_GAME && TF_GAME.hexHits; if (hits && hits.length) C.H = hits.map((h, i) => ({ t: h.target || moveTarget(i) || hxFoe(), dark: h.element !== "poison", dmg: h.amount }));
      else { const L = ccTargets(C); C.H = Array.from({ length: tv(C, "inst") }, (_, i) => ({ t: L[i % L.length], dark: tv(C, "e" + (i + 1)) === 0, dmg: tv(C, "dmg") })); }
      sfx("Absorb1", .22); sfx("Darkness1", .2); gameNum(a, (!TF_PAGE && TF_GAME && TF_GAME.hexMp) || 5 * C.H.length, { kind: "spend", resource: "mp" });
      flashActor(a, "#6a3a80", P).catch(() => {}); lean(a, -4 * a.baseFlip, P * .6).catch(() => {}); hxGlowPulse(center(a), hgt(a) * .5, HX_BRUISE, P + 120);
      hxRiseMotes(OX(a), OY(a) - 4 * a.s, OY(a) - hgt(a) * 1.1, a.s, nP(C, 10), P + 200, { spread: 16 }); await wait(P); } },
    { name: "Eruptions", gate: true, note: "one eruption per instance from beneath the target's feet: sigil + cracks flash, a dark (or bile-green) spout bursts up, the number, a jolt; the first is the gate", run: async (C) => { const a = HX_HINA(), G = tv(C, "gap"), Sg = tv(C, "sigil"), k = tv(C, "size") / 100;
      lean(a, 6 * a.baseFlip, 120).then(() => lean(a, 0, 400)).catch(() => {}); let first = true;
      await Promise.all(C.H.map((h, i) => (async () => { await wait(i * G); const t = h.t, ft = feet(t), rgb = h.dark ? HX_VIO : HX_BILE, s = t.s;
        hxSigil(ft, s * k * .9, Sg + 560, rgb); sfx("System_Tick", .26); sfx("Earth4", .1);
        hxGeyser(ft, wid(t) * .85 * tv(C, "wide") / 100, hgt(t) * k, h.dark, Sg + tv(C, "spout")); await wait(Sg);
        if (first) { first = false; markGate(); }
        hxRiseMotes(OX(t), ft.y - 2, ft.y - hgt(t) * k * 1.1, s, nP(C, tv(C, "motes")), 620, { rgb: h.dark ? HX_VIO : HX_BILE, spread: 16, dark: h.dark });
        hxWisp(OX(t) + rnd(-8, 8) * s, ft.y, ft.y - hgt(t) * k, s, 560, h.dark ? HX_BRUISE : "150,200,60");
        if (h.dark) { sfx("Darkness4", .26); flashActor(t, "#7a3a9a", 260).catch(() => {}); } else { sfx("Poison", .28); hxSplat(C, center(t), s * 1.2); flashActor(t, "#c8e85a", 260).catch(() => {}); }
        const J = tv(C, "jolt") * s; liftTo(t, J, 60, EASE.outCubic).then(() => liftTo(t, 0, 200, EASE.sine)).catch(() => {}); hitReact(t, "normal");
        gameNum(t, h.dmg, { element: h.dark ? "dark" : "poison" }); })()));
      await wait(260); } },
    { name: "Settle", note: "the spouts sink back into the floor, a little smoke lingers", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });
