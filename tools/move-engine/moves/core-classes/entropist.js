// ═════════ Entropist (core rulebook) — entropic spells + Stolen Time. Loads after head.js. HOST-NEUTRAL (move-engine).
// Hina casts. Palette: entropy violet over a near-black void, with a cold teal for time and chaos. Every spell opens with the
// same short cast (en_cast: a violet sigil turns under her feet, the hand gathers dark motes) so the class reads as one family.
// pixelfx: dark_eruption, dark_spray, dark_implosion, dark_vortex, dark_aura, dark_flame, dark_crescent, nox_hands, gm_heal, spot_violet.
// RPG Maker MV clips the game already plays: 101/102 darkness, 058 absorb, 059 poison, 055 powerdown, element hits.
// No text, no cut-ins: numbers, MISS and status icons are the game's own (page numbers via gameNum).
const EN_VIO = "150,90,255", EN_DEEP = "70,30,130", EN_TEAL = "110,255,215", EN_ASH = "190,180,200", EN_WHITE = "245,235,255";
const EN_EL_RGB = { fire: "255,140,60", ice: "150,220,255", bolt: "255,236,120", earth: "214,170,110", air: "160,255,200", light: "255,240,170", dark: "150,90,255", poison: "190,110,255" };
const EN_HINA = () => WA();
const enFoe = () => (TF_PAGE ? ORC : moveTarget(0)) || ORC;
// the ally a spell is cast on (page: Zarg); in the game the spell's target
const enAlly = () => (TF_PAGE ? ACT.zarg : moveTarget(0)) || WA();
const enEveryone = () => { const out = [...tfFoes(), ...tfAllies(), WA()]; return out.filter((a, i) => a && out.indexOf(a) === i); };
const TPE = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const RES1 = ["Hit", "Critical", "Miss"];
const enRes = (C, t) => moveCheck(t, () => ({ hit: tv(C, "res") !== 2, crit: tv(C, "res") === 1 }));

// the flat sigil that turns under a body (ground layer): two rings, six runes as ticks, a hexagram
function enSigil(a, ms, { rgb = EN_VIO, k = 1 } = {}) {
  const pt = feet(a), R = 78 * a.s * k;
  addP("ground", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => { const g = Math.min(1, u * 5), fade = u > .8 ? (1 - u) / .2 : 1, al = g * fade, rot = u * 2.2, r = R * (.7 + .3 * EASE.outCubic(g));
    c.save(); c.translate(p.x, p.y); c.scale(1, .32); glow(c, 0, 0, r * 1.3, rgb, .35 * al);
    c.strokeStyle = `rgba(${rgb},${.9 * al})`; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 1.5; c.beginPath(); c.arc(0, 0, r * .78, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(${EN_WHITE},${.7 * al})`; for (let i = 0; i < 12; i++) { const an = rot + i * Math.PI / 6; c.beginPath(); c.moveTo(Math.cos(an) * r * .8, Math.sin(an) * r * .8); c.lineTo(Math.cos(an) * r * .96, Math.sin(an) * r * .96); c.stroke(); }
    c.strokeStyle = `rgba(${rgb},${.6 * al})`; for (const o of [0, Math.PI / 3]) { c.beginPath(); for (let i = 0; i <= 3; i++) { const an = -rot * .7 + o + i * Math.PI * 2 / 3; c[i ? "lineTo" : "moveTo"](Math.cos(an) * r * .74, Math.sin(an) * r * .74); } c.stroke(); }
    c.restore(); } });
}
// dark motes drawn in to the hand
function enGather(a, ms, n, rgb = EN_VIO) { const h = hand(a);
  for (let i = 0; i < n; i++) { const an = rnd(0, Math.PI * 2), d = rnd(60, 120) * a.s, x0 = h.x + Math.cos(an) * d, y0 = h.y + Math.sin(an) * d * .8, del = rnd(0, ms * .5);
    addP("hit", { x: x0, y: y0, life: ms, draw: (c, p, u) => { const v = Math.max(0, (u * ms - del) / (ms - del)); if (v <= 0) return; const e = EASE.inCubic(v);
      glow(c, lerp(x0, h.x, e), lerp(y0, h.y, e), 7 * a.s, rgb, .9 * (1 - v * .4)); glow(c, lerp(x0, h.x, e), lerp(y0, h.y, e), 2.5 * a.s, EN_WHITE, 1 - v * .3); } }); }
  addP("hit", { x: h.x, y: h.y, life: ms + 160, draw: (c, p, u) => { const s = Math.sin(Math.min(1, u * 1.2) * Math.PI * .5); glow(c, p.x, p.y, 26 * a.s * s, rgb, .8 * (u > .85 ? (1 - u) / .15 : 1)); glow(c, p.x, p.y, 9 * a.s * s, EN_WHITE, .9 * (u > .85 ? (1 - u) / .15 : 1)); } });
}
// the cast every Entropist spell opens with
async function enCast(C, { snd = "Darkness1", rgb = EN_VIO } = {}) { const a = EN_HINA(), ms = tv(C, "cast");
  sfx(snd, .3); sfx("Magic1", .2); enSigil(a, ms + 380, { rgb }); enGather(a, ms, nP(C, 12), rgb);
  lean(a, -6 * a.baseFlip, ms * .6).catch(() => {}); flashActor(a, "#c9a8ff", ms).catch(() => {});
  await wait(ms); lean(a, 8 * a.baseFlip, 120).catch(() => {}); }
// ash flakes that drift up off a body (Umbra: matter turned to ash)
function enAsh(C, t, n = 14) { for (let i = 0; i < nP(C, n); i++) addP("hit", { x: OX(t) + rnd(-.35, .35) * wid(t), y: OY(t) - rnd(.1, .9) * hgt(t), vx: rnd(-.05, .05), vy: rnd(-.12, -.04), life: rnd(900, 1500), r: rnd(2, 4.5) * t.s, rot: rnd(0, 6),
  draw: (c, p, u) => { c.save(); c.translate(p.x + Math.sin(u * 9 + p.rot) * 6, p.y); c.rotate(p.rot + u * 4); c.fillStyle = `rgba(${u < .3 ? "255,170,220" : EN_ASH},${.85 * (1 - u)})`; c.fillRect(-p.r, -p.r * .5, p.r * 2, p.r); c.restore(); } }); }
// the status cues the Entropist hands out (the game shows the icon; this is the small beat): Weak · Slow · Poisoned
function enWeak(C, t) { statusBeat(t); sfx("Down2", .3); clip("055_powerdown_2", feet(t), { scale: tokenScaleAt(OY(t)) * .8 }); bbFalling(C, t, "150,130,255"); lean(t, -7, 260).then(() => lean(t, 0, 500)).catch(() => {}); }
function enSlow(C, t, rgb = EN_TEAL) { statusBeat(t); sfx("Down1", .3); ring(feet(t), { rgb, r0: 110 * t.s, r1: 24 * t.s, ms: 760, w: 5, s: 1 }); bbFalling(C, t, rgb);
  const h = head(t); addP("hit", { x: h.x, y: h.y - 16 * t.s, life: 900, draw: (c, p, u) => { const a = Math.sin(u * Math.PI), r = 15 * t.s; c.strokeStyle = `rgba(${rgb},${a})`; c.lineWidth = 2.5; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.stroke();
    const an = -Math.PI / 2 + u * 1.2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + Math.cos(an) * r * .8, p.y + Math.sin(an) * r * .8); c.stroke(); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y - r * .55); c.stroke(); } }); }
function enPoison(C, t) { statusBeat(t); clip("059_poison", center(t), { scale: t.s * .9 }); flashActor(t, "#c58cff", 380).catch(() => {});
  for (let i = 0; i < nP(C, 8); i++) addP("hit", { x: OX(t) + rnd(-.3, .3) * wid(t), y: OY(t) - rnd(.2, .7) * hgt(t), vy: rnd(-.08, -.03), life: rnd(700, 1100), r: rnd(4, 8) * t.s, draw: (c, p, u) => { c.strokeStyle = `rgba(${EN_EL_RGB.poison},${.9 * (1 - u)})`; c.lineWidth = 2; c.beginPath(); c.arc(p.x, p.y, p.r * (.6 + u * .6), 0, Math.PI * 2); c.stroke(); } }); }

// ───────── Umbra: HR + 15 dark to each target hit · opportunity: Weak
def("en_umbra", { status: "approved", who: "hina", boss: "ent", foes: 3, name: "Umbra", icon: "ic_umbra", tag: "Offensive spell · up to three targets · HR + 15 dark · opportunity: Weak",
  intro: "Hina's sigil turns and dark motes pour into her hand. She sweeps it out: a storm of black energy erupts under every target at once, and what it touches flakes away into drifting ash. With the opportunity, each target hit sags as Weak sets in.",
  rules: "The ◆ beat is the first eruption: the damage numbers land there. A missed target gets only a thin wisp and MISS. The Weak cue plays only with the opportunity.",
  tune: [T("n", "Targets", 3, 1, 3, 1), TO("res", "Result", RES_MULTI, 0), TO("opp", "Opportunity: Weak", ["No", "Yes"], 0), T("cast", "Cast (ms)", 520, 250, 1000, 10),
    T("gap", "Eruption stagger between targets (ms)", 90, 0, 300, 10), T("pillar", "Dark pillar stays (ms)", 420, 200, 900, 10), T("size", "Storm size (%)", 100, 60, 180, 5), T("dmg", "Damage shown (page)", 24, 1, 99, 1), T("hold", "Hold after (ms)", 600, 200, 1400, 20), TPE()],
  beats: [
    { name: "Cast", note: "the sigil turns, dark motes pour into her hand", run: async (C) => { C.L = ccTargets(C); C.R = bbResults(C, C.L, true); await enCast(C); } },
    { name: "Storm", gate: true, note: "black energy erupts under each target, the damage", run: async (C) => { const k = tv(C, "size") / 100; sfx("Darkness3", .4); sfx("Wind7", .2); fdim(.25, 160, "#0a0614").catch(() => {});
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], r = C.R[i]; if (i) await wait(tv(C, "gap")); if (!i) markGate();
        if (!r.hit) { const h = bbFx("dark_crescent", center(t), t, .5); tfStopAfter(h, 400); gameNum(t, 0, { kind: "miss" }); continue; }
        const e = bbFx("dark_eruption", feet(t), t, .95 * k, { rate: 1.3 }); tfStopAfter(e, tv(C, "pillar"), 160); const sp = bbFx("dark_implosion", center(t), t, .55 * k * (r.crit ? 1.2 : 1), { rate: 1.8 }); tfStopAfter(sp, 520, 160);
        flashActor(t, "#9a6bff", 320).catch(() => {}); hitReact(t, r.crit ? "strong" : "normal"); gameNum(t, tv(C, "dmg"), { element: "dark", crit: r.crit }); enAsh(C, t); }
      shake(6, 260).catch(() => {}); await wait(420); fdim(0, 300).catch(() => {}); } },
    { name: "Ash / Weak", note: "the ash drifts off; with the opportunity, the Weak cue on each target hit", run: async (C) => { if (tv(C, "opp") === 1) C.L.forEach((t, i) => { if (C.R[i].hit) enWeak(C, t); }); await wait(tv(C, "hold")); } },
  ] });

// ───────── Drain Vigor: HR + 15 dark, then Hina recovers half the HP lost
def("en_drain", { status: "approved", who: "hina", boss: "ent", foes: 1, name: "Drain Vigor", icon: "ic_drain-vigor", tag: "Offensive spell · one target · HR + 15 dark · you recover half the HP it lost",
  intro: "A dark aura rises round the foe and a violet ring closes on it while Hina pulls with an open hand. The dark hit lands, then a stream of crimson-violet life motes tears out of the foe and arcs back into her, and she glows with the game's heal.",
  rules: "The ◆ beat is the dark hit. The heal plays when the stream arrives (half of the HP the foe lost). On a miss, nothing is drained.",
  tune: [TO("res", "Result", RES1, 0), T("cast", "Cast (ms)", 460, 250, 1000, 10), T("grip", "Grip closes (ms)", 380, 150, 800, 10), T("flow", "Life stream (ms)", 620, 300, 1200, 20),
    T("dmg", "Damage shown (page)", 26, 1, 99, 1), T("hold", "Hold after (ms)", 460, 150, 1200, 20), TPE()],
  beats: [
    { name: "Cast", note: "the sigil, the reaching hand", run: async (C) => { C.r = enRes(C, enFoe()); await enCast(C, { snd: "Darkness2" }); } },
    { name: "Grip", gate: true, note: "a dark aura rises, a violet ring closes on the foe, the dark hit", run: async (C) => { const t = enFoe(); sfx("Darkness4", .38);
      const h = bbFx("dark_aura", feet(t), t, 1.1, { rate: .9 }); tfStopAfter(h, tv(C, "grip") + 500, 260); ring(feet(t), { rgb: EN_VIO, r0: 120 * t.s, r1: 30 * t.s, ms: tv(C, "grip"), w: 5, s: 1 }); await wait(tv(C, "grip")); markGate();
      if (!C.r.hit) { gameNum(t, 0, { kind: "miss" }); await wait(300); return; }
      const im = bbFx("dark_implosion", center(t), t, .9, { rate: 1.6 }); tfStopAfter(im, 700, 200); clip("102_darkness_one_2", center(t), { scale: t.s * (C.r.crit ? 1.1 : .9) });
      flashActor(t, "#9a6bff", 300).catch(() => {}); hitReact(t, C.r.crit ? "strong" : "normal"); gameNum(t, tv(C, "dmg"), { element: "dark", crit: C.r.crit }); await wait(260); } },
    { name: "Life stream", note: "crimson-violet motes arc back into Hina, the heal", run: async (C) => { if (!C.r.hit) { await wait(10); return; } const t = enFoe(), a = EN_HINA(), F = tv(C, "flow");
      sfx("Absorb1", .35); clip("058_absorb", center(t), { scale: t.s * .8 });
      for (let i = 0; i < nP(C, 16); i++) { const d = i * F * .025; (async () => { await wait(d); homing("hit", { x: center(t).x + rnd(-20, 20) * t.s, y: center(t).y + rnd(-30, 20) * t.s }, center(a), i % 3 ? "220,70,140" : EN_VIO, { ms: F * .7, arc: 90, r: 5 * a.s }); })().catch(() => {}); }
      await wait(F * .9); const g = bbFx("gm_heal", feet(a), a, 1.05); tfStopAfter(g, 1300, 300); sfx("Recovery", .3); flashActor(a, "#ffb0d8", 420).catch(() => {});
      if (TF_PAGE) gameNum(a, Math.floor(tv(C, "dmg") / 2), { kind: "gain" }); await wait(tv(C, "hold")); } },
  ] });

// ───────── Anomaly: the target's affinities collapse to Neutral (Vulnerabilities stay)
const EN_AFF = ["fire", "ice", "bolt", "earth", "air", "light", "dark", "poison"];
def("en_anomaly", { status: "approved", who: "hina", boss: "ent", foes: 1, name: "Anomaly", icon: "ic_anomaly", tag: "Spell · one creature · until the scene ends its Resistances, Immunities and Absorptions become Neutral",
  intro: "Eight small motes, one per damage type and each in its own colour, wheel round the foe. A violet ring of distortion closes on them; they flicker, lose their colour to grey and crack apart. A faint grey static clings to the foe after.",
  rules: "The ◆ beat is the collapse (where the game sets the Anomaly status). Pure look: no damage, no check.",
  tune: [T("cast", "Cast (ms)", 440, 250, 1000, 10), T("orbit", "Motes wheel (ms)", 700, 300, 1400, 20), T("close", "Distortion closes (ms)", 360, 150, 800, 10), T("hold", "Hold after (ms)", 520, 150, 1200, 20), TPE()],
  beats: [
    { name: "Cast", note: "the sigil, the gathering hand", run: async (C) => { await enCast(C, { snd: "Darkness1" }); } },
    { name: "Affinities", note: "eight coloured motes wheel round the foe", run: async (C) => { const t = enFoe(), c0 = center(t), O = tv(C, "orbit"), Cl = tv(C, "close"), Tot = O + Cl + 260;
      sfx("Magic3", .3); C.at = Date.now();
      EN_AFF.forEach((el, i) => addP("hit", { x: c0.x, y: c0.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, an = i * Math.PI / 4 + ms / 260, cl = ms < O ? 0 : Math.min(1, (ms - O) / Cl), R = wid(t) * (.9 - .45 * EASE.inCubic(cl));
        const x = p.x + Math.cos(an) * R, y = p.y + Math.sin(an) * R * .45, grey = cl, col = grey > .5 ? "150,150,160" : EN_EL_RGB[el], fl = cl > 0 && cl < 1 ? (Math.sin(ms / 18 + i) > 0 ? 1 : .35) : 1;
        if (ms > O + Cl) return; glow(c, x, y, 20 * t.s, col, .9 * fl * Math.min(1, ms / 160)); glow(c, x, y, 6 * t.s, grey > .5 ? "210,210,215" : "255,255,255", fl); } }));
      await wait(O); } },
    { name: "Collapse", gate: true, note: "the violet distortion closes, the motes go grey and crack", run: async (C) => { const t = enFoe(), c0 = center(t);
      sfx("Silence", .35); ring(c0, { rgb: EN_VIO, r0: wid(t) * .9, r1: wid(t) * .25, ms: tv(C, "close"), sy: .5, w: 5, layer: "hit", s: 1 });
      const im = bbFx("dark_implosion", c0, t, .75, { rate: 1.4 }); tfStopAfter(im, tv(C, "close") + 300, 200); await wait(tv(C, "close"));
      markGate(); sfx("Break", .35); sfx("Down2", .25); shards("hit", c0, "170,170,180", nP(C, 18), .6); flashActor(t, "#a9a9b8", 420).catch(() => {}); statusBeat(t); bbShiver(t, 360).catch(() => {});
      // the grey static that stays on it
      addP("hit", { x: c0.x, y: c0.y, life: tv(C, "hold") + 400, draw: (c, p, u) => { const a = Math.sin(u * Math.PI) * .7; c.strokeStyle = `rgba(200,200,210,${a})`; c.lineWidth = 1.5;
        for (let k = 0; k < 4; k++) { const y = p.y + rnd(-.45, .35) * hgt(t), x = p.x + rnd(-.3, .3) * wid(t); c.beginPath(); c.moveTo(x, y); c.lineTo(x + rnd(8, 22) * t.s, y + rnd(-3, 3)); c.stroke(); } } });
      await wait(tv(C, "hold")); } },
  ] });

// ───────── Mirror: the next offensive spell cast on the target hits its caster instead
def("en_mirror", { status: "approved", who: "hina", boss: "ent", side: "ally", foes: 1, name: "Mirror", icon: "ic_mirror", tag: "Spell · one creature · until the scene ends, the next offensive spell on it turns back on its caster",
  intro: "Hina points at the ally. A tall violet-rimmed pane of glass folds open in front of them, a bright glint runs across it, and it settles into a faint shimmer on their body. The last option previews the second take: when an enemy spell meets the mirror, the glass flashes and throws the spell back at its caster, then breaks.",
  rules: "The ◆ beat is the mirror closing (the game sets Mirror). The reflect take is a separate trigger in the game (when Mirror redirects a spell); it is shown here only as a preview.",
  tune: [T("cast", "Cast (ms)", 420, 250, 1000, 10), T("open", "Pane folds open (ms)", 380, 150, 800, 10), T("glint", "Glint sweep (ms)", 320, 150, 700, 10), T("size", "Pane size (%)", 100, 70, 150, 5),
    TO("reflect", "Preview: an enemy spell is reflected", ["No", "Yes"], 0), T("hold", "Hold after (ms)", 420, 150, 1200, 20), TPE()],
  beats: [
    { name: "Cast", note: "the sigil, she points at the ally", run: async (C) => { await enCast(C, { snd: "Magic4", rgb: "180,150,255" }); } },
    { name: "Mirror", gate: true, note: "a pane of glass folds open in front of the ally, a glint runs across it", run: async (C) => { const t = enAlly(), O = tv(C, "open"), G = tv(C, "glint"), k = tv(C, "size") / 100;
      const cx = OX(t) + face(t) * wid(t) * .55, cy = OY(t) - hgt(t) * .52, H = hgt(t) * 1.05 * k, W = H * .3, Tot = O + G + 420; C.pane = { x: cx, y: cy, W, H };
      sfx("Reflection", .38); sfx("Skill3", .2);
      addP("hit", { x: cx, y: cy, life: Tot, draw: (c, p, u) => { const ms = u * Tot, o = EASE.outBack ? EASE.outBack(Math.min(1, ms / O)) : EASE.outCubic(Math.min(1, ms / O)), fade = ms > O + G ? 1 - (ms - O - G) / 420 : 1, w = W * o;
        c.save(); c.globalAlpha = Math.max(0, fade); const g = c.createLinearGradient(p.x - w, p.y - H / 2, p.x + w, p.y + H / 2); g.addColorStop(0, "rgba(200,190,255,.22)"); g.addColorStop(.5, "rgba(255,255,255,.38)"); g.addColorStop(1, "rgba(140,110,230,.22)");
        c.fillStyle = g; c.beginPath(); c.ellipse(p.x, p.y, Math.max(1, w), H / 2, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = `rgba(${EN_VIO},.95)`; c.lineWidth = 3.5; c.stroke(); c.strokeStyle = `rgba(${EN_WHITE},.8)`; c.lineWidth = 1.2; c.beginPath(); c.ellipse(p.x, p.y, Math.max(1, w * .86), H * .43, 0, 0, Math.PI * 2); c.stroke();
        if (ms > O && ms < O + G) { const v = (ms - O) / G, y = p.y - H / 2 + H * v; c.save(); c.beginPath(); c.ellipse(p.x, p.y, w, H / 2, 0, 0, Math.PI * 2); c.clip(); const gl = c.createLinearGradient(0, y - 30, 0, y + 30); gl.addColorStop(0, "rgba(255,255,255,0)"); gl.addColorStop(.5, "rgba(255,255,255,.9)"); gl.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = gl; c.fillRect(p.x - w, y - 30, w * 2, 60); c.restore(); }
        c.restore(); } });
      await wait(O); markGate(); twinkles({ x: cx, y: cy }, { n: nP(C, 8), r: W * 1.2, rgb: "220,200,255" }); await wait(G); sfx("Up2", .25); flashActor(t, "#e0d2ff", 420).catch(() => {});
      for (let i = 0; i < nP(C, 10); i++) homing("hit", { x: cx + rnd(-W, W) * .6, y: cy + rnd(-H, H) * .4 }, center(t), "210,190,255", { ms: 360, arc: 30, r: 3 * t.s }); await wait(tv(C, "hold")); } },
    { name: "Preview · reflect (separate trigger)", note: "an enemy spell meets the mirror and flies back at its caster; the glass breaks", run: async (C) => { if (tv(C, "reflect") !== 1 || !TF_PAGE) { await wait(10); return; }
      const t = enAlly(), f = ORC, pane = C.pane, from = center(f); sfx("Fire1", .3); lean(f, -8 * f.baseFlip, 160).catch(() => {});
      await fly(from, { x: pane.x, y: pane.y }, { ms: 380, arc: 30, draw: SHAPE.orb ? SHAPE.orb(14, "255,140,60") : (c) => { glow(c, 0, 0, 22, "255,140,60", .9); glow(c, 0, 0, 8, "255,255,255", 1); } });
      sfx("Reflection", .45); flash("#fff", .25, 20, 120).catch(() => {}); ring({ x: pane.x, y: pane.y }, { rgb: EN_WHITE, r0: 10, r1: 110 * t.s, ms: 360, sy: 1, w: 4, layer: "hit" });
      await fly({ x: pane.x, y: pane.y }, from, { ms: 320, arc: 40, draw: (c) => { glow(c, 0, 0, 22, "255,140,60", .9); glow(c, 0, 0, 8, "255,255,255", 1); } });
      clip("003_hit_fire", from, { scale: f.s }); hitReact(f, "normal"); gameNum(f, 20, { element: "fire" }); sfx("Crash", .3); shards("hit", { x: pane.x, y: pane.y }, "220,210,255", nP(C, 16), .55); lean(f, 0, 200).catch(() => {}); await wait(500); } },
  ] });

// ───────── Dark Weapon: the weapon deals Dark damage; cast on her own weapon, a free attack in the same action
def("en_darkweapon", { status: "approved", who: "hina", boss: "ent", foes: 1, name: "Dark Weapon", icon: "ic_dark-weapon", tag: "Spell · a willing creature's weapon · its damage becomes Dark · own weapon: a free attack",
  intro: "Hina's sigil turns and a black flame runs up the chosen weapon, wreathing the holder in a dark aura for a moment. If she enchants her own weapon and takes the free attack, the flame doesn't settle: she makes one run-up straight in and cuts with a violet-black slash, all in one go.",
  rules: "The ◆ beat is the weapon catching the dark flame (the game sets Dark Weapon). With the free attack, the strike is the attack's own hit (its result and damage are the game's).",
  tune: [TO("who", "Whose weapon", ["Hina's own", "An ally's (Zarg)"], 0), TO("atk", "Free attack (own weapon only)", ["No", "Yes"], 1), TW_M(), TO("res", "Attack result", RES1, 0),
    T("cast", "Cast (ms)", 420, 250, 1000, 10), T("imbue", "Flame runs up the weapon (ms)", 420, 200, 900, 10), T("dmg", "Attack damage shown (page)", 18, 1, 99, 1), T("hold", "Hold after (ms)", 420, 150, 1200, 20), TPE()],
  beats: [
    { name: "Cast", note: "the sigil, the gathering hand", run: async (C) => { C.own = tv(C, "who") === 0; C.holder = C.own ? EN_HINA() : (TF_PAGE ? ACT.zarg : moveTarget(0)) || EN_HINA(); await enCast(C, { snd: "Darkness2" }); } },
    { name: "Imbue", gate: true, note: "a black flame runs up the weapon, a dark aura round the holder", run: async (C) => { const b = C.holder, a = EN_HINA(), h = hand(b), I = tv(C, "imbue");
      if (b !== a) { homing("hit", hand(a), h, EN_VIO, { ms: 340, arc: 60, r: 6 * a.s }); await wait(340); }
      sfx("Darkness5", .35); sfx("Equip1", .25); const au = bbFx("dark_aura", feet(b), b, 1.05); tfStopAfter(au, I + 200, 260);
      const fl = bbFx("dark_flame", { x: h.x, y: h.y + 10 * b.s }, b, .42, { rate: 1.3 }); tfStopAfter(fl, I + 500, 260);
      markGate(); edgeGlint(b, { ms: I * .8, rgb: EN_VIO });
      // the black flame drawn on the weapon itself (canvas, so it shows at once): violet tongues licking up from hand to tip
      addP("hit", { x: h.x, y: h.y, life: I + 360, draw: (c, p, u) => { const h = hand(b), tip = weaponTip(b), al = Math.min(1, u * 4) * (u > .75 ? (1 - u) / .25 : 1);
        for (let i = 0; i < 7; i++) { const v = i / 6, x = lerp(h.x, tip.x, v), y = lerp(h.y, tip.y, v) - Math.sin(u * 30 + i) * 4 * b.s, r = (16 - i) * b.s * (1 + .2 * Math.sin(u * 40 + i * 2));
          glow(c, x, y - r * .6, r * 1.6, EN_DEEP, .8 * al); glow(c, x, y - r * .5, r, EN_VIO, .85 * al); } glow(c, tip.x, tip.y, 10 * b.s, EN_WHITE, al); } });
      { const tip = weaponTip(b); for (let i = 0; i < nP(C, 10); i++) ember("hit", lerp(h.x, tip.x, rnd(0, 1)), lerp(h.y, tip.y, rnd(0, 1)), EN_VIO, { life: rnd(500, 900) }); } flashActor(b, "#9a6bff", I).catch(() => {}); await wait(I); } },
    { name: "Free attack", note: "own weapon only: one run-up, a violet-black slash (the attack's own hit)", run: async (C) => { if (!C.own || tv(C, "atk") !== 1) { await wait(tv(C, "hold")); return; }
      const a = EN_HINA(), t = enFoe(), w = bbMelee(C), r = moveCheck(t, () => ({ hit: tv(C, "res") !== 2, crit: tv(C, "res") === 1 }));
      await bbRunTo(a, [t], 360); await lean(a, -14 * a.baseFlip, 100); sfx(w.swing, .4); sfx("Darkness3", .25); await lean(a, 18 * a.baseFlip, 80);
      slashSheet(center(t), -.35, { L: hgt(t) * 1.1, w: 36 * t.s, rgb: EN_VIO, ms: 320 }); flash("#2a1446", .3, 20, 140).catch(() => {}); if (r.hit) { const cr = bbFx("dark_crescent", center(t), t, .95); tfStopAfter(cr, 500); clip("101_darkness_one_1", center(t), { scale: t.s * .8 }); }
      bbLand(t, r, { ...w, tint: "hue-rotate(230deg) saturate(1.6)" }, tv(C, "dmg")); await hitstop(60); await wait(260); lean(a, 0, 120).catch(() => {}); await backHome(a, { quiet: true }); await wait(tv(C, "hold")); } },
  ] });

// ───────── Gamble: a chaotic vortex; roll WLP once per 10 MP, keep one die; the number decides
const EN_ROLLS = ["1 · Hina loses half her HP and MP", "2-3 · everyone is Poisoned", "4-6 · everyone is Slow", "7-8 · up to three creatures heal 50 and are cured", "9+ · 30 damage to any number of foes"];
const EN_GAMBLE_EL = ["air", "bolt", "dark", "earth", "fire", "poison"];
const EN_EL_HIT = { air: ["091_wind_one_1", "Wind2"], bolt: ["005_hit_thunder", "Thunder1"], dark: ["101_darkness_one_1", "Darkness3"], earth: ["086_earth_one_1", "Earth1"], fire: ["003_hit_fire", "Fire1"], poison: ["059_poison", "Poison"] };
// a die: a tumbling cube drawn as a rhombus with pips of light
function enDie(from, to, ms, kept, a) { addP("hit", { x: from.x, y: from.y, life: ms + 700, draw: (c, p, u) => { const t = Math.min(1, u * (ms + 700) / ms), x = lerp(from.x, to.x, EASE.outCubic(t)), y = lerp(from.y, to.y, t) - Math.sin(t * Math.PI) * 120 * a.s,
  after = u * (ms + 700) - ms, fade = kept ? 1 : (after > 0 ? Math.max(0, 1 - after / 300) : 1), s = 15 * a.s * (kept && after > 0 ? 1 + .25 * Math.sin(Math.min(1, after / 200) * Math.PI) : 1);
  if (fade <= 0) return; c.save(); c.translate(x, y); c.rotate(t < 1 ? t * 9 : 0); c.globalAlpha = fade; glow(c, 0, 0, s * 2.4, kept ? EN_TEAL : EN_VIO, .7); c.fillStyle = "rgba(25,15,45,.95)"; c.strokeStyle = `rgba(${kept ? EN_TEAL : EN_VIO},1)`; c.lineWidth = 2.5;
  c.beginPath(); c.rect(-s, -s, s * 2, s * 2); c.fill(); c.stroke(); c.fillStyle = `rgba(${EN_WHITE},1)`; for (const [dx, dy] of [[-.5, -.5], [.5, .5], [0, 0]]) { c.beginPath(); c.arc(dx * s, dy * s, s * .17, 0, Math.PI * 2); c.fill(); } c.restore(); } }); }
def("en_gamble", { status: "approved", who: "hina", boss: "ent", foes: 3, name: "Gamble", icon: "ic_gamble", tag: "Spell · roll your WLP die once per 10 MP, keep one · 1 to 9+ decide what happens",
  intro: "A vortex of chaotic energy spins open in front of Hina, flecked with every element's colour. Glowing dice tumble out of it, one per 10 MP she spent; all but the kept one fade, and the kept one flares teal. Then the result plays: a backlash on Hina, a poison mist or a slowing wave over everyone on the field, healing light on up to three creatures, or a rain of random-element hits on the foes.",
  rules: "The ◆ beat is the kept die flaring (where the game applies the result). Pick the result and the 9+ damage type below. Everyone means every creature on the scene, Hina included.",
  tune: [TO("roll", "Kept die", EN_ROLLS, 4), TO("el", "9+ damage type (d6)", EN_GAMBLE_EL.map((e) => e[0].toUpperCase() + e.slice(1)), 4), T("dice", "Dice rolled (1 per 10 MP)", 2, 1, 3, 1),
    T("cast", "Cast (ms)", 400, 250, 1000, 10), T("spin", "Vortex spins (ms)", 700, 300, 1400, 20), T("tumble", "Dice tumble (ms)", 520, 250, 1000, 10), T("dmg", "9+ damage shown (page)", 30, 1, 99, 1), T("hold", "Hold after (ms)", 600, 200, 1400, 20), TPE()],
  beats: [
    { name: "Cast", note: "the sigil, the gathering hand", run: async (C) => { await enCast(C, { snd: "Darkness1" }); } },
    { name: "Vortex", note: "a chaotic vortex in front of Hina, flecked with every element's colour", run: async (C) => { const a = EN_HINA(), S = tv(C, "spin"), top = { x: OX(a) + face(a) * wid(a) * 1.2, y: OY(a) - hgt(a) * .85 };
      sfx("Magic2", .32); sfx("Wind7", .22); const v = bbFx("dark_vortex", { x: top.x, y: top.y + hgt(a) * .5 }, a, .7, { rate: 1.2 }); tfStopAfter(v, S + tv(C, "tumble") + 300, 300); C.top = top;
      const cols = Object.values(EN_EL_RGB); for (let i = 0; i < nP(C, 22); i++) { const an0 = rnd(0, Math.PI * 2), r0 = rnd(20, 70) * a.s, col = pick(cols), del = rnd(0, S * .5);
        addP("hit", { x: top.x, y: top.y, life: S + 300, draw: (c, p, u) => { const ms = u * (S + 300) - del; if (ms < 0) return; const an = an0 + ms / 120, r = r0 * (1 - ms / (S + 600)); glow(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .4, 6 * a.s, col, .9 * (1 - u)); } }); }
      await wait(S); } },
    { name: "Dice", gate: true, note: "the dice tumble out; the kept one flares teal", run: async (C) => { const a = EN_HINA(), n = tv(C, "dice"), U = tv(C, "tumble");
      sfx("Dice", .45); for (let i = 0; i < n; i++) enDie(C.top, { x: OX(a) + face(a) * (60 + i * 46) * a.s, y: OY(a) - hgt(a) * .15 }, U, i === n - 1, a);
      await wait(U + 120); markGate(); sfx("Bell3", .32); const kp = { x: OX(a) + face(a) * (60 + (n - 1) * 46) * a.s, y: OY(a) - hgt(a) * .15 }; ring(kp, { rgb: EN_TEAL, r0: 6, r1: 70 * a.s, ms: 420, sy: 1, w: 4, layer: "hit" }); twinkles(kp, { n: nP(C, 6), r: 40 * a.s, rgb: EN_TEAL }); await wait(360); } },
    { name: "Result", note: "what the kept die does", run: async (C) => { const a = EN_HINA(), roll = tv(C, "roll");
      if (roll === 0) { sfx("Darkness4", .4); const im = bbFx("dark_implosion", center(a), a, .9, { rate: 1.5 }); tfStopAfter(im, 700); flashActor(a, "#7a4bd0", 380).catch(() => {}); hurt(a, "#7a4bd0").catch(() => {});
        if (TF_PAGE) { gameNum(a, 31); await wait(260); gameNum(a, 24, { resource: "mp" }); } }
      else if (roll === 1) { sfx("Poison", .4); fdim(.22, 200, "#1c0a24").catch(() => {}); for (const t of enEveryone()) { enPoison(C, t); await wait(40); } }
      else if (roll === 2) { sfx("System_Tick", .3); for (const t of enEveryone()) { enSlow(C, t); await wait(40); } }
      else if (roll === 3) { sfx("Recovery", .35); const L = [a, ...tfAllies()].slice(0, 3); for (const t of L) { const g = bbFx("gm_heal", feet(t), t, 1.05); tfStopAfter(g, 1300, 300); clip("045_cure_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .7 }); flashActor(t, "#c6ffe8", 400).catch(() => {}); if (TF_PAGE) gameNum(t, 50, { kind: "gain" }); await wait(80); } }
      else { const el = EN_GAMBLE_EL[tv(C, "el")], [ck, sk] = EN_EL_HIT[el]; sfx(sk, .4); let first = true;
        for (const t of tfFoes()) { homing("hit", C.top, center(t), EN_EL_RGB[el], { ms: 360, arc: 80, r: 7 * t.s }); }
        await wait(360); for (const t of tfFoes()) { clip(ck, center(t), { scale: t.s }); flashActor(t, "#" + EN_EL_RGB[el].split(",").map((x) => (+x).toString(16).padStart(2, "0")).join(""), 260).catch(() => {}); hitReact(t, "normal"); gameNum(t, tv(C, "dmg"), { element: el }); if (first) { shake(6, 220).catch(() => {}); first = false; } await wait(60); } }
      await wait(tv(C, "hold")); fdim(0, 300).catch(() => {}); } },
  ] });

// ───────── Stolen Time: spend up to SL × 5 MP; one option per 5 MP, each at most once
const EN_ST_OPTS = [["slow", "A foe suffers Slow"], ["unslow", "An ally recovers from Slow"], ["equip", "An ally takes the Equipment action for free"], ["next", "An ally acts right after Hina"]];
// the big clock: a translucent dial behind Hina, hands that run backwards while time is pulled
function enClock(pt, R, Tot, pullAt, pullMs) { addP("hit", { x: pt.x, y: pt.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, g = EASE.outCubic(Math.min(1, ms / 260)), fade = ms > Tot - 320 ? (Tot - ms) / 320 : 1, al = g * fade, r = R * (.6 + .4 * g);
  const back = ms < pullAt ? ms / 900 : pullAt / 900 - Math.min(1, (ms - pullAt) / pullMs) * 3.5;
  c.save(); glow(c, p.x, p.y, r * 1.15, EN_TEAL, .18 * al); c.fillStyle = `rgba(20,30,45,${.28 * al})`; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.fill();
  c.strokeStyle = `rgba(${EN_TEAL},${.9 * al})`; c.lineWidth = 3; c.stroke(); c.lineWidth = 1.2; c.beginPath(); c.arc(p.x, p.y, r * .86, 0, Math.PI * 2); c.stroke();
  for (let i = 0; i < 12; i++) { const an = i * Math.PI / 6, k = i % 3 ? .9 : .8; c.lineWidth = i % 3 ? 1.5 : 3; c.beginPath(); c.moveTo(p.x + Math.cos(an) * r * k, p.y + Math.sin(an) * r * k); c.lineTo(p.x + Math.cos(an) * r * .98, p.y + Math.sin(an) * r * .98); c.stroke(); }
  c.strokeStyle = `rgba(${EN_WHITE},${al})`; c.lineCap = "round"; const hA = -Math.PI / 2 + back * .5, mA = -Math.PI / 2 + back * 6;
  c.lineWidth = 4; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + Math.cos(hA) * r * .5, p.y + Math.sin(hA) * r * .5); c.stroke(); c.lineWidth = 2.5; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + Math.cos(mA) * r * .78, p.y + Math.sin(mA) * r * .78); c.stroke();
  glow(c, p.x, p.y, 8, EN_TEAL, al); c.restore(); } }); }
def("en_stolen", { status: "approved", who: "hina", boss: "ent", foes: 1, name: "Stolen Time", icon: "ic_stolen-time", tag: "Skill · spend up to SL × 5 MP · one option per 5 MP (each once): Slow, end Slow, free Equipment, an ally acts next",
  intro: "A translucent teal clock face opens behind Hina, ticking. She closes her hand and pulls: the hands spin backwards and a teal hand of light flies off for each option she paid for. A foe gets a slowing ring, an ally's Slow cracks and falls away, an ally's hand catches a glint (free Equipment), or an ally gets a bright mark and hops forward to act next.",
  rules: "The ◆ beat is the pull (the hands reverse; the game spends the MP). Each option's beat plays on its own target in the order listed. Turn options on or off below.",
  tune: [TO("slow", EN_ST_OPTS[0][1], ["No", "Yes"], 1), TO("unslow", EN_ST_OPTS[1][1], ["No", "Yes"], 0), TO("equip", EN_ST_OPTS[2][1], ["No", "Yes"], 0), TO("next", EN_ST_OPTS[3][1], ["No", "Yes"], 1),
    T("tick", "Clock ticks before the pull (ms)", 640, 300, 1400, 20), T("pull", "Hands run backwards (ms)", 420, 200, 900, 10), T("size", "Clock size (%)", 100, 60, 160, 5), T("gap", "Between options (ms)", 260, 100, 600, 10), T("hold", "Hold after (ms)", 420, 150, 1200, 20), TPE()],
  beats: [
    { name: "Clock", note: "a teal clock face opens behind Hina, ticking", run: async (C) => { const a = EN_HINA(), K = tv(C, "tick"), P = tv(C, "pull"), n = EN_ST_OPTS.filter(([k]) => tv(C, k) === 1).length;
      C.ck = { x: OX(a) - face(a) * wid(a) * .15, y: OY(a) - hgt(a) * 1.05 }; enClock(C.ck, 70 * a.s * tv(C, "size") / 100, K + P + n * (tv(C, "gap") + 300) + 600, K, P);
      sfx("Magic1", .25); enSigil(a, K + P + 300, { rgb: EN_TEAL }); for (let i = 0; i < Math.max(1, Math.floor(K / 220)); i++) { sfx("System_Tick", .3); await wait(K / Math.max(1, Math.floor(K / 220))); } } },
    { name: "Pull", gate: true, note: "she closes her hand; the hands spin backwards", run: async (C) => { const a = EN_HINA(); markGate(); sfx("clock_regress", .4); sfx("Skill3", .22);
      lean(a, -10 * a.baseFlip, 160).catch(() => {}); flashActor(a, "#a8fff0", 380).catch(() => {}); ring(C.ck, { rgb: EN_TEAL, r0: 20, r1: 150 * a.s, ms: 420, sy: 1, w: 3, layer: "hit" }); await wait(tv(C, "pull")); lean(a, 0, 160).catch(() => {}); } },
    { name: "Options", note: "a teal hand of light flies to each chosen target, then its beat", run: async (C) => { const allies = tfAllies(), foe = enFoe(); let ai = 0;
      for (const [k] of EN_ST_OPTS) { if (tv(C, k) !== 1) continue; const t = k === "slow" ? foe : (TF_PAGE ? allies[ai++ % allies.length] : (moveTarget(0) || allies[0]));
        sfx("Wind7", .18); homing("hit", C.ck, center(t), EN_TEAL, { ms: 300, arc: 70, r: 6 * t.s }); await wait(300);
        if (k === "slow") enSlow(C, t);
        else if (k === "unslow") { sfx("Up2", .3); sfx("Break", .22); shards("hit", feet(t), EN_TEAL, nP(C, 12), .5); ring(feet(t), { rgb: EN_TEAL, r0: 24 * t.s, r1: 120 * t.s, ms: 500, w: 4, s: 1 }); flashActor(t, "#b8fff0", 360).catch(() => {}); twinkles(center(t), { n: nP(C, 6), r: 50 * t.s, rgb: EN_TEAL }); }
        else if (k === "equip") { sfx("Equip1", .35); edgeGlint(t, { ms: 340, rgb: EN_TEAL }); twinkles(hand(t), { n: nP(C, 5), r: 26 * t.s, rgb: EN_TEAL }); }
        else { sfx("Bell3", .3); const h = head(t); addP("hit", { x: h.x, y: h.y - 26 * t.s, life: 700, draw: (c, p, u) => { const s = Math.sin(u * Math.PI); glow(c, p.x, p.y, 18 * t.s * s, EN_TEAL, .9); c.fillStyle = `rgba(255,255,255,${s})`; c.beginPath(); c.moveTo(p.x, p.y + 9 * t.s); c.lineTo(p.x - 7 * t.s, p.y - 4 * t.s); c.lineTo(p.x + 7 * t.s, p.y - 4 * t.s); c.closePath(); c.fill(); } });
          await liftTo(t, 18 * t.s, 140); await liftTo(t, 0, 160, EASE.inCubic); afterimage(t, { opacity: .35, ms: 260 }); }
        await wait(tv(C, "gap")); }
      await wait(tv(C, "hold")); } },
  ] });
