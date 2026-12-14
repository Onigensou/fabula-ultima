// ═════════ Commander · Dancer · Chanter (High Fantasy Atlas) — class action animations. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover (WA, ORC, foeList, bbFx, bbShiver …).
// Commander = chess pieces drawn in gold light. Dancer = the existing dance base (three hop-spins, Fall + Up1, GG twinkles)
// plus a creature motif. Chanter = music notes in the key's colour, a volume shape, a tone ending.
// No floating text, no cut-ins. Numbers, MISS and statuses are the game's own.
Object.assign(GROUPS, { cmd: "Commander", dan: "Dancer · 9 new dances + Showstopper", danref: "Dancer · already in the game (pacing reference)", cha: "Chanter" });
const HF_PAGE = typeof CASTER === "undefined";
const HX = (h) => { const n = parseInt(h.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };
const CM_GOLD = "255,214,120", CM_VIO = "176,110,255", CM_RED = "255,90,70", CM_GREY = "170,176,186", CM_MANA = "90,175,255", CM_HEAL = "110,230,140", HF_WHITE = "255,250,235";
// the game names its lists (game.js sets HF_GAME from the action: { allies, foes, verse, vol }); a list it leaves out is TARGETS
let HF_GAME = null;
// the allies of the caster (page: the party line minus the caster; game: HF_GAME.allies, else the action's own targets)
const hfAllies = () => (HF_PAGE ? ["hina", "zarg", "keren", "blanche"].map((n) => ACT[n]).filter((a) => a && a !== WA()) : (HF_GAME && HF_GAME.allies) || TARGETS);
const hfFoes = () => (HF_PAGE ? foeList() : (HF_GAME && HF_GAME.foes) || TARGETS);
const hfTint = (h) => `sepia(1) saturate(4) hue-rotate(${h - 38}deg) brightness(1.3)`;
// a copy of a battler drawn over the "field" layer for ms: whatever that layer draws there sits BEHIND the body (wings, a fan)
function hfFront(a, ms) { const cp = battlerCopy(a, $("ffx"), OX(a), OY(a) - (a.lift || 0), { h: hgt(a), flip: a.flip, z: 4400 }); wait(ms).then(() => cp.fade(0, 120)).then(() => cp.remove()).catch(() => cp.remove()); }
const hfMid = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });

// ───────── statuses: the game shows the icon; the animation gives each one its own small cue
async function hfStatus(t, st) { statusBeat(t);
  if (st === "Shaken") { sfx("down1", .3); flashActor(t, "#8fb4ff", 420).catch(() => {}); await bbShiver(t, 480); }
  else if (st === "Dazed") { sfx("Paralyze1", .3); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); await wait(500); }
  else if (st === "Slow") { sfx("down1", .3); flashActor(t, "#9aa6c0", 520).catch(() => {}); await squash(t, 1.06, .9, 220); await squash(t, 1, 1, 260); }
  else if (st === "Weak") { sfx("Darkness1", .25); flashActor(t, "#d8c8a8", 520).catch(() => {}); await lean(t, -10 * t.baseFlip, 220); await lean(t, 0, 260); }
  else await wait(400); }

// ───────── chess pieces (Commander): drawn on the hit canvas, base at (x, y), h tall
function cmPiece(c, kind, x, y, h, rgb, a = 1) { const u = h / 100; c.save(); c.translate(x, y); c.globalAlpha = Math.max(0, Math.min(1, a));
  glow(c, 0, -h * .5, h * .75, rgb, .4); c.fillStyle = `rgba(${rgb},.92)`; c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = Math.max(1.5, 2.4 * u); c.lineJoin = "round";
  const shape = (f) => { c.beginPath(); f(); c.closePath(); c.fill(); c.stroke(); };
  shape(() => { c.moveTo(-30 * u, 0); c.lineTo(30 * u, 0); c.lineTo(25 * u, -10 * u); c.lineTo(-25 * u, -10 * u); });
  shape(() => { c.rect(-20 * u, -17 * u, 40 * u, 7 * u); });
  if (kind === "knight") shape(() => { c.moveTo(-16 * u, -17 * u); c.lineTo(-15 * u, -52 * u); c.lineTo(-6 * u, -80 * u); c.lineTo(2 * u, -96 * u); c.lineTo(8 * u, -84 * u); c.lineTo(27 * u, -64 * u); c.lineTo(23 * u, -53 * u); c.lineTo(7 * u, -57 * u); c.lineTo(17 * u, -17 * u); });
  else if (kind === "rook") { shape(() => { c.moveTo(-17 * u, -17 * u); c.lineTo(-14 * u, -70 * u); c.lineTo(14 * u, -70 * u); c.lineTo(17 * u, -17 * u); });
    shape(() => { c.moveTo(-20 * u, -70 * u); c.lineTo(-20 * u, -90 * u); c.lineTo(-11 * u, -90 * u); c.lineTo(-11 * u, -82 * u); c.lineTo(-4 * u, -82 * u); c.lineTo(-4 * u, -90 * u); c.lineTo(4 * u, -90 * u); c.lineTo(4 * u, -82 * u); c.lineTo(11 * u, -82 * u); c.lineTo(11 * u, -90 * u); c.lineTo(20 * u, -90 * u); c.lineTo(20 * u, -70 * u); }); }
  else { shape(() => { c.moveTo(-14 * u, -17 * u); c.quadraticCurveTo(-7 * u, -46 * u, -9 * u, -60 * u); c.lineTo(9 * u, -60 * u); c.quadraticCurveTo(7 * u, -46 * u, 14 * u, -17 * u); });
    if (kind === "bishop") { shape(() => { c.ellipse(0, -76 * u, 12 * u, 17 * u, 0, 0, Math.PI * 2); }); shape(() => { c.arc(0, -97 * u, 5 * u, 0, Math.PI * 2); });
      c.strokeStyle = "rgba(40,20,10,.55)"; c.beginPath(); c.moveTo(-3 * u, -84 * u); c.lineTo(7 * u, -71 * u); c.stroke(); }
    else if (kind === "queen") { shape(() => { c.moveTo(-15 * u, -60 * u); c.lineTo(-21 * u, -88 * u); c.lineTo(-9 * u, -72 * u); c.lineTo(0, -96 * u); c.lineTo(9 * u, -72 * u); c.lineTo(21 * u, -88 * u); c.lineTo(15 * u, -60 * u); });
      for (const [px, py] of [[-21, -88], [0, -96], [21, -88]]) shape(() => { c.arc(px * u, py * u - 4 * u, 4 * u, 0, Math.PI * 2); }); }
    else if (kind === "king") { shape(() => { c.rect(-13 * u, -76 * u, 26 * u, 16 * u); }); shape(() => { c.rect(-3 * u, -100 * u, 6 * u, 24 * u); }); shape(() => { c.rect(-10 * u, -93 * u, 20 * u, 6 * u); }); }
    else shape(() => { c.arc(0, -70 * u, 13 * u, 0, Math.PI * 2); }); }
  c.restore(); }
// a piece that rises out of a point, holds, then fades (one particle). o.rise px, o.ms life, o.in / o.out fractions
function cmPieceFx(kind, pt, h, rgb, { ms = 1200, rise = 40, fin = .2, fout = .25, layer = "hit", sway = 0 } = {}) {
  addP(layer, { x: pt.x, y: pt.y, life: ms, comp: "source-over", draw: (c, p, u) => { const a = u < fin ? u / fin : u > 1 - fout ? (1 - u) / fout : 1, k = EASE.outCubic(Math.min(1, u / Math.max(.01, fin * 1.4)));
    cmPiece(c, kind, p.x + Math.sin(u * 6) * sway, p.y + rise * (1 - k), h * (.85 + .15 * k), rgb, a); } }); }
// a floor sigil: two rings and a small piece mark, lingers
function cmSigil(pt, rgb, kind, s, ms = 1400) { addP("ground", { x: pt.x, y: pt.y, life: ms, comp: "source-over", draw: (c, p, u) => { const a = Math.min(1, u * 5) * (u > .7 ? (1 - u) / .3 : 1), r = 70 * s;
  c.save(); c.globalAlpha = a; c.strokeStyle = `rgba(${rgb},.9)`; c.lineWidth = 3; c.beginPath(); c.ellipse(p.x, p.y, r, r * .32, 0, 0, Math.PI * 2); c.stroke();
  c.setLineDash([8, 6]); c.lineDashOffset = -u * 60; c.beginPath(); c.ellipse(p.x, p.y, r * .72, r * .23, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
  glow(c, p.x, p.y, r * .9, rgb, .25); c.restore(); cmPiece(c, kind, p.x, p.y + 4, 26 * s, rgb, a * .7); } }); }
// a chain of links between two points (Tithe)
function cmChain(p, q, rgb, ms, delay = 0) { addP("hit", { x: p.x, y: p.y, life: ms + delay, draw: (c, _, u0) => { const T = ms + delay, e = u0 * T - delay; if (e < 0) return; const u = e / ms;
  const grow = EASE.outCubic(Math.min(1, u * 2.2)), a = u > .75 ? (1 - u) / .25 : 1, n = 16, L = Math.hypot(q.x - p.x, q.y - p.y), ang = Math.atan2(q.y - p.y, q.x - p.x);
  c.save(); c.translate(p.x, p.y); c.rotate(ang); c.globalAlpha = a; c.strokeStyle = `rgba(${rgb},.95)`; c.lineWidth = 3; c.shadowColor = `rgb(${rgb})`; c.shadowBlur = 10;
  for (let i = 0; i < n * grow; i++) { const x = (i + .5) * L / n, y = Math.sin(i * .9 + u * 6) * 6; c.beginPath(); if (i % 2) c.ellipse(x, y, L / n * .62, 4, 0, 0, Math.PI * 2); else c.ellipse(x, y, L / n * .62, 7, 0, 0, Math.PI * 2); c.stroke(); }
  c.restore(); } }); }

// ═════════ Bishop's Edict — Tithe or Zeal until your next turn.
def("bishop", { status: "approved", who: "blanche", boss: "cmd", foes: 3, name: "Bishop's Edict", icon: "i_cmd", tag: "Command · Tithe or Zeal · until your next turn",
  intro: "The Commander raises a hand and a golden bishop piece rises behind them. Tithe: violet mana chains wrap across the whole field. Zeal: red sparks run up every ally's weapon. The bishop then sinks into a floor sigil that stays under the Commander.",
  rules: "No check. The menu pick decides the branch. In the game the floor sigil fades with the animation; the effect's icon is the game's own.",
  tune: [TO("br", "Edict", ["Tithe (mana chains)", "Zeal (weapons charge)"], 0), T("size", "Bishop size (px)", 150, 80, 240, 10), T("hold", "Edict hold (ms)", 700, 300, 1400, 20), T("chains", "Tithe chain lines", 3, 1, 5, 1)],
  beats: [
    { name: "The raised hand", note: "a golden bishop rises behind", run: async (C) => { const a = WA(); sfx("SE_footstamp2", .4); await lean(a, -8 * a.baseFlip, 140);
      sfx("Saint2", .35); C.bp = { x: OX(a) - face(a) * wid(a) * .55, y: OY(a) - 10 * a.s }; cmPieceFx("bishop", C.bp, tv(C, "size") * a.s, CM_GOLD, { ms: 1300 + tv(C, "hold"), rise: 60 * a.s, fin: .3, fout: .2 });
      flashActor(a, "#ffe4a0", 300).catch(() => {}); await wait(520); } },
    { name: "The edict", gate: true, note: "Tithe chains or Zeal sparks", run: async (C) => { const a = WA(); markGate();
      if (tv(C, "br") === 0) { sfx("Twine", .45); sfx("Darkness3", .25); fdim(.25, 300, "#12061e").catch(() => {});
        const n = tv(C, "chains"); for (let i = 0; i < n; i++) { const y = n === 1 ? 420 : 240 + i * 360 / (n - 1); cmChain({ x: 60, y: y + 60 }, { x: 1620, y: y - 40 }, CM_VIO, tv(C, "hold") + 500, i * 90); }
        for (const t of [...hfFoes(), ...hfAllies(), a]) flashActor(t, "#b88cff", 360).catch(() => {}); }
      else { sfx("Powerup", .35); sfx("Fire1", .2);
        for (const t of [a, ...hfAllies()]) { const h = hand(t); sparks(h, 10, CM_RED, .7); bloom(h, 50 * t.s, CM_RED, 360); flashActor(t, "#ff8a7a", 380).catch(() => {});
          addP("hit", { x: h.x, y: h.y, life: tv(C, "hold"), draw: (c, p, u) => { for (let i = 0; i < 3; i++) glow(c, p.x + rnd(-6, 6), p.y - u * 40 - i * 12, 8, CM_RED, .8 * (1 - u)); } }); } }
      await wait(tv(C, "hold")); } },
    { name: "The sigil", note: "the bishop settles into the floor", run: async (C) => { const a = WA(); fdim(0, 400).catch(() => {}); sfx("Magic1", .3); cmSigil(feet(a), tv(C, "br") ? CM_RED : CM_VIO, "bishop", a.s, 1500); lean(a, 0, 160).catch(() => {}); await wait(900); } },
  ] });

// ═════════ Charging Cavalry — an ally makes a free attack. r3 (user note): no line to the target. The Commander steps up, a sword
// (the game's Item Icon/sword.png) appears overhead, straight up, then tilts toward the enemy line like leading a charge; the knight lands on the ally.
let CM_SWORD_IMG = null;
const cmSwordImg = () => { if (!CM_SWORD_IMG && M.sprites.cm_sword) { CM_SWORD_IMG = new Image(); CM_SWORD_IMG.src = M.sprites.cm_sword; } return CM_SWORD_IMG; };
// v4 (user note: too big; the actor should look like they hold it): the sword is HELD. Its grip sits on the actor's hand and it
// pivots there. S = { who, len (blade length px), ang (0 = straight up), a, lift, glint }; drawn while S.on.
const CM_SWORD_DIAG = 1.27, CM_SWORD_GRIP = .36;   // the icon's sword runs corner to corner (~1.27 × the icon size); the grip is ~14% in from its lower end
function cmSwordGrip(S) { const h = hand(S.who); return { x: h.x, y: h.y - S.lift }; }
function cmSwordTip(S) { const g = cmSwordGrip(S), r = S.len * (1 - CM_SWORD_GRIP + .5) * .74; return { x: g.x + Math.sin(S.ang) * r, y: g.y - Math.cos(S.ang) * r }; }
function cmSwordFx(S, ms) { addP("hit", { x: 0, y: 0, life: ms, comp: "source-over", draw: (c) => { const img = cmSwordImg(); if (!S.on || !img || !img.complete || S.a <= 0) return;
  const g = cmSwordGrip(S), box = S.len / CM_SWORD_DIAG;
  c.save(); c.translate(g.x, g.y); c.rotate(S.ang); c.globalAlpha = S.a;
  c.translate(0, -S.len * (.5 - CM_SWORD_GRIP + .14)); glow(c, 0, 0, S.len * .45, CM_GOLD, .3 * S.a);
  c.rotate(-Math.PI / 4); c.imageSmoothingEnabled = false;   // the icon points up-right: -45° stands it up
  c.shadowColor = `rgb(${CM_GOLD})`; c.shadowBlur = 10; c.drawImage(img, -box / 2, -box / 2, box, box); c.restore();
  if (S.glint > 0) { const t = cmSwordTip(S); glow(c, t.x, t.y, 20 * S.glint, "255,250,220", S.glint); } } }); }
def("cavalry", { who: "blanche", boss: "cmd", foes: 1, name: "Charging Cavalry", icon: "i_cmd", tag: "Command · an ally attacks for free",
  intro: "A war call. The Commander steps up and a gold-hilted sword appears overhead, straight up. The sword then tilts toward the enemy line, like a commander leading a charge. A gold knight piece then rises behind the ally, who lights up with a ready bounce. The ally stays where they are; their free attack is their own next action.",
  rules: "No check. The ally's free attack is not in this animation: in the game they press it themselves right after, with their own weapon animation. The sword is the game's own Item Icon/sword.png.",
  changes: [{ id: "cav-r4", re: "sword is too big, adjust scaling so it fits the actor like the actor is holding it", text: "The sword is now held: its grip sits on Blanche's hand and it pivots there, about half her height long (slider: Sword length, % of the actor's height; Grip above the hand). It still rises straight up, then tilts toward the enemy line, and the knight still lands on the ally." }],
  tune: [T("size", "Sword length (% of the actor's height)", 50, 30, 80, 2), T("lift", "Grip above the hand (px)", 6, 0, 40, 2), T("raise", "Sword raised (ms)", 560, 250, 1100, 20), T("tilt", "Tilt toward the enemies (deg)", 55, 30, 80, 5), T("hold", "Tilted hold (ms)", 420, 150, 1000, 20), T("rally", "Rally hold (ms)", 700, 300, 1400, 20)],
  beats: [
    { name: "Step up", note: "DashA step, the sword appears overhead", run: async (C) => { const a = WA(); sfx("DashA", .45); await stepOut(a, 46 * a.s); sfx("SE_footstamp2", .4); dustBurst(feet(a), { n: 6, s: a.s });
      const lift = tv(C, "lift") * a.s; C.sw = { who: a, len: tv(C, "size") / 100 * hgt(a), ang: 0, a: 0, lift: lift - 24 * a.s, glint: 0, on: true };
      cmSwordFx(C.sw, 1200 + tv(C, "raise") + tv(C, "hold") + 1400); sfx("Powerup", .3); lean(a, -8 * a.baseFlip, 140).catch(() => {}); flashActor(a, "#ffe4a0", 320).catch(() => {});
      await tween(300, EASE.outCubic, (k) => { C.sw.a = k; C.sw.lift = lift - 24 * a.s * (1 - k); });
      sparks(cmSwordTip(C.sw), 8, CM_GOLD, .6); tween(260, EASE.sine, (k) => { C.sw.glint = Math.sin(k * Math.PI); }).catch(() => {}); await wait(tv(C, "raise")); } },
    { name: "Lead the charge", gate: true, note: "the sword tilts toward the enemy line", run: async (C) => { const a = WA(), F = hfFoes(), dir = Math.sign(F.reduce((s, t) => s + OX(t), 0) / F.length - OX(a)) || face(a);
      lean(a, 12 * a.baseFlip, 120).catch(() => {}); sfx("wswing", .45); sfx("Wind4", .3); markGate(); const A = dir * tv(C, "tilt") * Math.PI / 180;
      await tween(240, EASE.outBack, (k) => { C.sw.ang = A * k; });
      const tip = cmSwordTip(C.sw); sparks(tip, 10, CM_GOLD, .7); bloom(tip, 40 * a.s, CM_GOLD, 360);
      tween(280, EASE.sine, (k) => { C.sw.glint = Math.sin(k * Math.PI); }).catch(() => {}); await wait(tv(C, "hold")); } },
    { name: "Rally the ally", note: "the knight rises behind the ally, ready bounce", run: async (C) => { const a = WA(), al = hfAllies()[0];
      sfx("Up1", .4); sfx("Success_1", .3); const s0 = cmSwordTip(C.sw);
      for (let i = 0; i < 3; i++) addP("hit", { x: s0.x, y: s0.y, life: 700, draw: (c, p, u) => { const e = Math.max(0, u * 1.2 - i * .12), k = Math.min(1, e), x = p.x + (OX(al) - p.x) * k, y = p.y + (OY(al) - hgt(al) * .55 - p.y) * k - Math.sin(k * Math.PI) * 60;
        glow(c, x, y, 18, CM_GOLD, .9 * (1 - u)); } });
      tween(360, EASE.outCubic, (k) => { C.sw.a = 1 - k; }).then(() => { C.sw.on = false; }).catch(() => {});
      await wait(420); flashActor(al, "#ffd36b", 500).catch(() => {}); bloom(hfMid(al), 90 * al.s, CM_GOLD, 460);
      cmPieceFx("knight", { x: OX(al) - face(al) * wid(al) * .45, y: OY(al) - 6 * al.s }, 120 * al.s, CM_GOLD, { ms: 400 + tv(C, "rally"), rise: 50 * al.s, fin: .25, fout: .3 });
      ring(feet(al), { rgb: CM_GOLD, r0: 20, r1: 110, ms: 520, w: 4, s: al.s });
      await squash(al, 1.08, .9, 110); await squash(al, .96, 1.06, 120); await squash(al, 1, 1, 140); sparks(hand(al), 8, CM_GOLD, .6);
      await wait(tv(C, "rally") - 370); } },
    { name: "Back", run: async () => { const a = WA(); lean(a, 0, 160).catch(() => {}); await stepBack(a); } },
  ] });

// ═════════ King's Castle — Siege (enemies) or Supply (allies) until your next turn.
const CM_TOWERS = [[110, 330], [150, 640], [1560, 250], [1600, 600]];
def("castle", { status: "approved", who: "blanche", boss: "cmd", foes: 3, name: "King's Castle", icon: "i_cmd", tag: "Command · Siege or Supply · until your next turn",
  intro: "Four golden rook towers rise at the edges of the board. Siege: grey stone walls close around the enemies and their healing dims (a green cross greys out over each). Supply: blue motes rain on every ally. The towers then fade into a faint ring under the Commander.",
  rules: "No check. Supply's MP number is the game's own (example below).",
  tune: [TO("br", "Castle", ["Siege (enemies)", "Supply (allies)"], 0), T("tower", "Tower height (px)", 130, 70, 220, 10), T("hold", "Effect hold (ms)", 800, 300, 1500, 20), T("mp", "Supply MP, example", 10, 5, 20, 5)],
  beats: [
    { name: "Towers rise", note: "rooks at the board's edges", run: async (C) => { const a = WA(); sfx("Earth1", .35); sfx("Saint2", .25); lean(a, -6 * a.baseFlip, 140).catch(() => {});
      CM_TOWERS.forEach(([x, y], i) => { const s = tokenScaleAt(y); cmPieceFx("rook", { x, y }, tv(C, "tower") * s, CM_GOLD, { ms: 1500 + tv(C, "hold"), rise: 80 * s, fin: .22, fout: .25 }); dustBurst({ x, y }, { n: 8, s }); });
      shake(4, 300).catch(() => {}); await wait(560); } },
    { name: "The castle", gate: true, note: "Siege walls or Supply motes", run: async (C) => { markGate();
      if (tv(C, "br") === 0) { sfx("Earth2", .4); sfx("Down2", .25); const F = hfFoes(), cx = F.reduce((s, t) => s + OX(t), 0) / F.length, cy = F.reduce((s, t) => s + OY(t), 0) / F.length;
        addP("ground", { x: cx, y: cy, life: tv(C, "hold") + 600, comp: "source-over", draw: (c, p, u) => { const k = EASE.outCubic(Math.min(1, u * 3)), a = u > .75 ? (1 - u) / .25 : 1, R = 300 * k + 40;
          c.save(); c.globalAlpha = a; c.strokeStyle = `rgba(${CM_GREY},.95)`; c.lineWidth = 14; c.beginPath(); c.ellipse(p.x, p.y, R, R * .42, 0, 0, Math.PI * 2); c.stroke();
          c.strokeStyle = "rgba(90,92,100,.8)"; c.lineWidth = 2; for (let i = 0; i < 28; i++) { const an = i / 28 * Math.PI * 2; c.beginPath(); c.moveTo(p.x + Math.cos(an) * (R - 7), p.y + Math.sin(an) * (R - 7) * .42); c.lineTo(p.x + Math.cos(an) * (R + 7), p.y + Math.sin(an) * (R + 7) * .42); c.stroke(); }
          c.fillStyle = `rgba(${CM_GREY},${.12 * k})`; c.beginPath(); c.ellipse(p.x, p.y, R, R * .42, 0, 0, Math.PI * 2); c.fill(); c.restore(); } });
        for (const t of F) { flashActor(t, "#9aa0a8", 520).catch(() => {}); const h = head(t);
          addP("hit", { x: h.x, y: h.y - 20, life: tv(C, "hold") + 200, comp: "source-over", draw: (c, p, u) => { const g = Math.min(1, u * 2.2), col = `${lerp(110, 150, g) | 0},${lerp(230, 150, g) | 0},${lerp(140, 150, g) | 0}`, a = u > .8 ? (1 - u) / .2 : 1;
            c.globalAlpha = a; c.fillStyle = `rgba(${col},.95)`; c.fillRect(p.x - 5, p.y - 16, 10, 32); c.fillRect(p.x - 16, p.y - 5, 32, 10); if (g >= 1) { c.strokeStyle = "rgba(60,60,66,.9)"; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x - 18, p.y + 16); c.lineTo(p.x + 18, p.y - 16); c.stroke(); } c.globalAlpha = 1; } }); } }
      else { sfx("Recovery", .35); for (const t of [WA(), ...hfAllies()]) { const h = head(t);
          for (let i = 0; i < 12; i++) addP("hit", { x: h.x + rnd(-40, 40) * t.s, y: h.y - rnd(60, 160), vy: rnd(.12, .2), life: rnd(500, 800), draw: (c, p, u) => glow(c, p.x, p.y, 9, CM_MANA, .9 * Math.sin(u * Math.PI)) });
          wait(420).then(() => { bbFx("gm_mp", feet(t), t, .9); gameNum(t, tv(C, "mp"), { kind: "gain", resource: "mp" }); }).catch(() => {}); } }
      await wait(tv(C, "hold")); } },
    { name: "Faint ring", note: "the towers fade into a ring", run: async (C) => { const a = WA(); lean(a, 0, 160).catch(() => {}); sfx("Magic1", .25); cmSigil(feet(a), CM_GOLD, "rook", a.s, 1300); await wait(800); } },
  ] });

// ═════════ Queen's Gambit — an attack, then heal an ally or use a command for free.
def("gambit", { status: "approved", who: "blanche", boss: "cmd", foes: 1, name: "Queen's Gambit", icon: "i_cmd", tag: "Command · attack, then heal or a free command",
  intro: "A queen piece flashes on the Commander's weapon, then the weapon's own attack plays. Heal branch: a green crown settles on an ally's head with the heal. Command branch: it hands off to that command's own animation.",
  rules: "The attack is a stand-in (the weapon's own animation in the game). The command branch shows only the hand-off glint; the chosen command plays its own animation after.",
  tune: [TO("br", "After the attack", ["Heal an ally", "Use a command"], 0), T("hp", "HP, example", 20, 5, 40, 5), T("crown", "Crown size (px)", 46, 24, 80, 2)],
  beats: [
    { name: "Queen on the weapon", note: "a queen-piece flash", run: async (C) => { const a = WA(), h = hand(a); sfx("Saint1", .3); sfx("Switch2", .25);
      cmPieceFx("queen", { x: h.x, y: h.y + 20 }, 64 * a.s, CM_GOLD, { ms: 620, rise: 10, fin: .25, fout: .35 }); bloom(h, 60 * a.s, CM_GOLD, 360); await wait(380); } },
    { name: "The gambit", gate: true, note: "green crown, or the command hand-off", run: async (C) => { const a = WA(); markGate();
      if (tv(C, "br") === 0) { const al = hfAllies()[0], h = head(al), s = tv(C, "crown") * al.s; sfx("Success_1", .35); sfx("Heal3", .3);
        addP("hit", { x: h.x, y: h.y - 10, life: 1100, comp: "source-over", draw: (c, p, u) => { const k = EASE.outBack ? EASE.outBack(Math.min(1, u * 2.4)) : EASE.out(Math.min(1, u * 2.4)), a2 = u > .7 ? (1 - u) / .3 : 1, y = p.y - 40 * (1 - Math.min(1, u * 2.4));
          c.save(); c.globalAlpha = a2; glow(c, p.x, y, s * 1.2, CM_HEAL, .5); c.fillStyle = `rgba(${CM_HEAL},.95)`; c.strokeStyle = "#fff"; c.lineWidth = 2; const w = s * .5 * k;
          c.beginPath(); c.moveTo(p.x - w, y); c.lineTo(p.x - w * 1.15, y - w * .9); c.lineTo(p.x - w * .45, y - w * .45); c.lineTo(p.x, y - w * 1.1); c.lineTo(p.x + w * .45, y - w * .45); c.lineTo(p.x + w * 1.15, y - w * .9); c.lineTo(p.x + w, y); c.closePath(); c.fill(); c.stroke(); c.restore(); } });
        await wait(360); clip("041_heal_one_1", feet(al), { scale: al.s }); gameNum(al, tv(C, "hp"), { kind: "gain" }); await wait(800); }
      else { sfx("Saint2", .3); cmPieceFx("queen", { x: OX(a), y: OY(a) - hgt(a) * 1.05 }, 40 * a.s, CM_GOLD, { ms: 700, rise: 14 }); twinkles(head(a), { n: 8, r: 40, rgb: CM_GOLD }); await wait(700); } } },
  ] });

// ═════════ Tabula Rasa (Heroic) — every enemy loses 10 / 20 / 30 HP (not damage).
def("tabula", { status: "approved", who: "blanche", boss: "cmd", foes: 3, name: "Tabula Rasa (Heroic)", icon: "i_cmd", tag: "Heroic · after Crushing Chariot · every enemy loses HP",
  intro: "The board flashes white and a chess-tile grid sweeps across every enemy from the Commander's side. Each enemy shudders as its tiles light up; the HP loss shows as the game's white numbers.",
  rules: "HP loss, not damage (no affinity, no crit). 10 / 20 / 30 by level; the number is an example.",
  tune: [T("sweep", "Grid sweep (ms)", 620, 300, 1200, 20), T("tile", "Tile size (px)", 48, 28, 80, 2), T("flash", "White flash (%)", 55, 0, 100, 5), T("hp", "HP lost, example", 20, 10, 30, 10)],
  beats: [
    { name: "Board flash", note: "the field turns white", run: async (C) => { const a = WA(); sfx("Flash1", .4); sfx("Saint4", .3); lean(a, 10 * a.baseFlip, 140).catch(() => {}); flash("#ffffff", tv(C, "flash") / 100, 40, 420).catch(() => {}); await wait(260); } },
    { name: "The grid sweeps", gate: true, note: "tiles light under each enemy, they shudder", run: async (C) => { const F = hfFoes(), sw = tv(C, "sweep"), S = tv(C, "tile"), x0 = 40, x1 = 700, y0 = 170, y1 = 680; sfx("Wind2", .3);
      addP("ground", { x: 0, y: 0, life: sw + 900, draw: (c, p, u0) => { const e = u0 * (sw + 900), front = x1 - (x1 - x0) * Math.min(1, e / sw), fade = e > sw + 300 ? 1 - (e - sw - 300) / 600 : 1;
        c.save(); for (let y = y0; y < y1; y += S * .5) for (let x = x0; x < x1; x += S) { if (x < front) continue; const odd = ((Math.round((x - x0) / S) + Math.round((y - y0) / (S * .5))) & 1), lit = Math.max(0, 1 - (x - front) / 160);
          c.fillStyle = odd ? `rgba(255,255,255,${(.18 + .5 * lit) * fade})` : `rgba(40,40,60,${(.14 + .2 * lit) * fade})`; c.fillRect(x, y, S - 2, S * .5 - 2); } c.restore(); } });
      let first = true; const order = F.slice().sort((p, q) => OX(q) - OX(p));
      for (const t of order) { const lag = Math.max(0, (x1 - OX(t)) / (x1 - x0) * sw); wait(lag).then(() => { if (first) { first = false; markGate(); } sfx("Break", .25); flashActor(t, "#ffffff", 420).catch(() => {}); bbShiver(t, 420).catch(() => {}); gameNum(t, tv(C, "hp")); }); }
      await wait(sw + 700); lean(WA(), 0, 200).catch(() => {}); } },
  ] });

// ═════════ DANCER — the shared base is the shipped dance, exactly: three hop-spins of 300 ms (scaleX = cos, 26 px hop,
// 20 px sway that alternates), two tinted GG twinkles per hop, Fall at 0 and Up1 at 900. k = speed (Showstopper: 1.3).
async function dnBase(C, a, hue, k = 1) { const SP = 300 / k, dir = face(a); sfx("Fall", .385);
  for (let i = 0; i < 3; i++) { const m = hfMid(a); for (let j = 0; j < 2; j++) clip("gg_twinkle", { x: m.x + rnd(-50, 50) * a.s, y: m.y + rnd(-50, 50) * a.s }, { scale: a.s * 1.3, filter: hfTint(hue) });
    await tween(SP, EASE.sine, (u) => { a.kx = Math.cos(u * Math.PI * 2); a.lift = Math.sin(u * Math.PI) * 26 * a.s; setPos(a, dir * 20 * a.s * Math.sin(u * Math.PI) * (i % 2 ? -1 : 1), a.dy); }); }
  a.kx = 1; a.lift = 0; setPos(a, 0, a.dy); sfx("Up1", .35); }
const DN_YES = (from, to) => TO("res", "Result", [`Already ${from} → suffers ${to}`, `Not ${from} (no effect)`], 0);
const DN_RT = () => TO("opt", "Option", ["Resistance", "Your damage becomes this type"], 0);
const DN_FML = () => TO("fml", "Follow My Lead", ["Off", "On (an ally too)"], 0);
// a wave of rings from the dancer to a target (Banshee wail, Satyr pipes)
function dnRings(a, to, { n = 3, rgb = "200,240,255", gap = 110, ms = 420, w = 4 } = {}) { const m0 = hfMid(a), ang = Math.atan2(to.y - m0.y, to.x - m0.x);
  for (let i = 0; i < n; i++) addP("hit", { x: m0.x, y: m0.y, life: ms + i * gap, draw: (c, p, u0) => { const T = ms + i * gap, e = u0 * T - i * gap; if (e < 0) return; const u = e / ms;
    const x = lerp(p.x, to.x, u), y = lerp(p.y, to.y, u), r = 16 + 30 * u; c.save(); c.translate(x, y); c.rotate(ang); c.strokeStyle = `rgba(${rgb},${1 - u * .7})`; c.lineWidth = w; c.beginPath(); c.ellipse(0, 0, r * .35, r, 0, -1.2, 1.2); c.stroke(); c.restore(); } }); }
// a music note (Satyr, Chanter): head, stem, flag; kind 1 = two beamed notes
function hfNote(c, x, y, s, rgb, a, kind = 0) { c.save(); c.globalAlpha = Math.max(0, a); c.fillStyle = `rgb(${rgb})`; c.strokeStyle = `rgb(${rgb})`; c.lineWidth = 2 * s; c.shadowColor = `rgb(${rgb})`; c.shadowBlur = 8;
  const hd = (hx) => { c.beginPath(); c.ellipse(hx, y, 6 * s, 4.4 * s, -.45, 0, Math.PI * 2); c.fill(); c.beginPath(); c.moveTo(hx + 5.4 * s, y - 1); c.lineTo(hx + 5.4 * s, y - 22 * s); c.stroke(); };
  if (kind) { hd(x - 8 * s); hd(x + 8 * s); c.lineWidth = 4 * s; c.beginPath(); c.moveTo(x - 2.6 * s, y - 22 * s); c.lineTo(x + 13.4 * s, y - 25 * s); c.stroke(); }
  else { hd(x); c.beginPath(); c.moveTo(x + 5.4 * s, y - 22 * s); c.quadraticCurveTo(x + 14 * s, y - 15 * s, x + 11 * s, y - 8 * s); c.stroke(); }
  c.restore(); }
function hfNotes(pt, { n = 6, rgb = "255,255,255", r = 40, life = 900, s = 1, up = .08 } = {}) { for (let i = 0; i < n; i++) { const kind = i % 3 === 2 ? 1 : 0;
  addP("hit", { x: pt.x + rnd(-r, r), y: pt.y + rnd(-r * .5, r * .5), vx: rnd(-.03, .03), vy: -rnd(up * .5, up), life: rnd(life * .8, life * 1.2), draw: (c, p, u) => hfNote(c, p.x + Math.sin(u * 9 + i) * 5, p.y, s, rgb, Math.sin(u * Math.PI), kind) }); } }

let DN_GATE = true; const dnGate = () => { if (DN_GATE) markGate(); };
const DN = {};   // the nine dance motifs: (C, a, k) → plays after the base; the gate is inside
DN.banshee = { name: "Banshee Dance", hue: 190, rgb: "200,240,255", side: "foe", tag: "Instant · Slow → Shaken", tune: () => [DN_YES("Slow", "Shaken")],
  intro: "After the spins the dancer throws the head back in a silent wail: pale rings rush to the target. If it is already Slow, it shudders into Shaken.",
  run: async (C, a, k) => { const t = ORC; sfx("Wind2", .35); sfx("Darkness2", .25); await lean(a, -14 * a.baseFlip, 120 / k); dnRings(a, center(t), { n: 4, gap: 90 / k, ms: 380 / k }); await wait(420 / k); dnGate();
    if (tv(C, "res") === 0) await hfStatus(t, "Shaken"); else { lean(t, -6 * t.baseFlip, 140).then(() => lean(t, 0, 180)).catch(() => {}); await wait(320 / k); } lean(a, 0, 140).catch(() => {}); } };
DN.hydra = { name: "Hydra Dance", hue: 200, rgb: "90,180,255", side: "self", tag: "Until your next turn · HP or MP back when hurt", tune: () => [DN_FML()],
  intro: "Three water serpent heads rise behind the dancer, sway once and sink into a blue swirl at the feet. With Follow My Lead the ally gets a smaller swirl.",
  run: async (C, a, k) => { const water = (t, sc, ms) => { const b = { x: OX(t), y: OY(t) - 6 };
      for (let i = 0; i < 3; i++) addP("hit", { x: b.x, y: b.y, life: ms, draw: (c, p, u) => { const g = EASE.outCubic(Math.min(1, u * 2.2)) * (u > .75 ? (1 - u) / .25 : 1), off = (i - 1) * 38 * t.s * sc, H = hgt(t) * 1.05 * sc * g, sw = Math.sin(u * 9 + i) * 14 * t.s;
        c.save(); c.strokeStyle = "rgba(90,180,255,.85)"; c.lineWidth = 12 * t.s * sc; c.lineCap = "round"; c.shadowColor = "#5ab4ff"; c.shadowBlur = 14; c.beginPath(); c.moveTo(p.x + off * .4, p.y); c.bezierCurveTo(p.x + off * 1.2, p.y - H * .4, p.x + off - 20 * t.s, p.y - H * .75, p.x + off + sw, p.y - H); c.stroke();
        c.fillStyle = "rgba(210,240,255,.95)"; c.beginPath(); c.ellipse(p.x + off + sw - face(t) * 8 * t.s * sc, p.y - H, 14 * t.s * sc, 9 * t.s * sc, 0, 0, Math.PI * 2); c.fill(); c.restore(); } });
      ring(feet(t), { rgb: "90,180,255", r0: 20, r1: 90 * sc, ms: ms * .6, w: 5, s: t.s }); };
    sfx("Water2", .4); water(a, 1, 1100 / k); await wait(300 / k); dnGate(); sfx("Water1", .3); flashActor(a, "#8ad0ff", 360).catch(() => {});
    if (tv(C, "fml")) { const al = hfAllies()[0]; water(al, .7, 900 / k); flashActor(al, "#8ad0ff", 360).catch(() => {}); } await wait(700 / k); } };
DN.kraken = { name: "Kraken Dance", hue: 270, rgb: "70,40,110", side: "foe", tag: "Instant · Dazed → Slow", tune: () => [DN_YES("Dazed", "Slow")],
  intro: "Dark ink tendrils curl up out of the ground around the target and squeeze. If it is already Dazed, it is dragged down into Slow.",
  run: async (C, a, k) => { const t = ORC, f = feet(t); sfx("Water3", .35); sfx("Darkness1", .25); ring(f, { rgb: "40,20,60", r0: 10, r1: 100, ms: 420 / k, w: 10, s: t.s });
    for (let i = 0; i < 5; i++) { const an = -Math.PI + i * Math.PI / 4 + rnd(-.2, .2), side = Math.cos(an) * 60 * t.s;
      addP("hit", { x: f.x + side, y: f.y, life: 1000 / k, comp: "source-over", draw: (c, p, u) => { const g = EASE.outCubic(Math.min(1, u * 2)) * (u > .7 ? (1 - u) / .3 : 1), H = hgt(t) * .9 * g, curl = Math.sin(u * 8 + i) * 20;
        c.save(); c.strokeStyle = "rgba(48,22,80,.92)"; c.lineWidth = 10 * t.s * (1 - u * .4); c.lineCap = "round"; c.shadowColor = "#6a3aa0"; c.shadowBlur = 10; c.beginPath(); c.moveTo(p.x, p.y);
        c.bezierCurveTo(p.x - side * .2, p.y - H * .4, p.x - side * .9 + curl, p.y - H * .7, p.x - side * .5, p.y - H); c.stroke(); c.restore(); } }); }
    await wait(360 / k); dnGate(); bbShiver(t, 360).catch(() => {}); if (tv(C, "res") === 0) await hfStatus(t, "Slow"); else await wait(360 / k); } };
DN.maenad = { name: "Maenad Dance", hue: 330, rgb: "200,40,90", side: "foe", tag: "Instant · the target loses MP", tune: () => [T("mp", "MP lost, example", 10, 6, 12, 2)],
  intro: "Wine-red petals whirl off the last spin and swirl around the target; blue MP shards break away from it.",
  run: async (C, a, k) => { const t = ORC, c0 = center(t); sfx("Flower", .3); sfx("Wind4", .25);
    for (let i = 0; i < 14; i++) fly(hfMid(a), { x: c0.x + rnd(-40, 40) * t.s, y: c0.y + rnd(-50, 50) * t.s }, { ms: rnd(380, 560) / k, arc: rnd(-90, 90), spin: 8, draw: (cx) => { cx.fillStyle = "rgba(200,40,90,.95)"; cx.beginPath(); cx.ellipse(0, 0, 7, 3.5, 0, 0, Math.PI * 2); cx.fill(); } }).catch(() => {});
    await wait(520 / k); dnGate(); sfx("Absorb2", .35); flashActor(t, "#7fb6ff", 360).catch(() => {});
    for (let i = 0; i < 10; i++) { const an = rnd(-2.6, -.5); fly(c0, { x: c0.x + Math.cos(an) * 90, y: c0.y + Math.sin(an) * 90 }, { ms: 420, ease: EASE.out, draw: (cx) => { cx.fillStyle = `rgba(${CM_MANA},.9)`; cx.fillRect(-4, -4, 8, 8); } }).catch(() => {}); }
    gameNum(t, tv(C, "mp"), { resource: "mp" }); await wait(560 / k); } };
DN.nightmare = { name: "Nightmare Dance", hue: 280, rgb: "150,90,230", side: "foe", tag: "Instant · Shaken → Weak", tune: () => [DN_YES("Shaken", "Weak")],
  intro: "A violet haze rolls off the dancer and wraps the target, two pale eyes open in it. If the target is already Shaken, it sags into Weak.",
  run: async (C, a, k) => { const t = ORC, c0 = center(t); sfx("Darkness4", .3); const h = bbFx("dark_smoke", feet(t), t, .9); vignette(.35, 300).catch(() => {});
    addP("hit", { x: c0.x, y: c0.y - hgt(t) * .25, life: 900 / k, draw: (c, p, u) => { const a2 = Math.sin(u * Math.PI); for (const dx of [-14, 14]) { glow(c, p.x + dx * t.s, p.y, 14, "220,200,255", a2); c.fillStyle = `rgba(255,255,255,${a2})`; c.beginPath(); c.ellipse(p.x + dx * t.s, p.y, 5, 2.5 * a2 + .3, 0, 0, Math.PI * 2); c.fill(); } } });
    await wait(420 / k); dnGate(); sfx("Stare", .35); if (tv(C, "res") === 0) await hfStatus(t, "Weak"); else await wait(380 / k); vignette(0, 300).catch(() => {}); h.stop(300); } };
DN.peacock = { name: "Peacock Dance", hue: 160, rgb: "40,200,170", side: "foe", tag: "Instant · the target must include you", tune: () => [T("fan", "Fan size (px)", 120, 60, 200, 10)],
  intro: "A fan of peacock feathers opens behind the dancer, every eye glinting. The target's head snaps toward the dancer and a gold mark settles on it.",
  run: async (C, a, k) => { const t = ORC, b = { x: OX(a), y: OY(a) - hgt(a) * .55 }, R = tv(C, "fan") * a.s; sfx("SE_manto", .4); sfx("Saint2", .25);
    hfFront(a, 1300 / k); addP("field", { x: b.x, y: b.y, life: 1300 / k, comp: "source-over", draw: (c, p, u) => { const g = EASE.outBack ? EASE.outBack(Math.min(1, u * 2.4)) : Math.min(1, u * 2.4), a2 = u > .75 ? (1 - u) / .25 : 1; c.save(); c.globalAlpha = a2;
      for (let i = 0; i < 11; i++) { const an = -Math.PI / 2 + (i - 5) * .27 * g, x = p.x + Math.cos(an) * R * g, y = p.y + Math.sin(an) * R * g;
        c.strokeStyle = "rgba(60,170,120,.9)"; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(x, y); c.stroke(); c.fillStyle = "rgba(30,160,150,.85)"; c.beginPath(); c.ellipse(x, y, 13 * a.s, 18 * a.s, an + Math.PI / 2, 0, Math.PI * 2); c.fill();
        c.fillStyle = "rgba(255,210,90,.95)"; c.beginPath(); c.arc(x, y, 7 * a.s, 0, Math.PI * 2); c.fill(); c.fillStyle = "rgba(30,40,140,1)"; c.beginPath(); c.arc(x, y, 3.5 * a.s, 0, Math.PI * 2); c.fill(); } c.restore(); } });
    await wait(480 / k); dnGate(); sfx("BattleCursor_2", .4); twinkles(b, { n: 10, r: R * .8, rgb: "255,220,120" }); lean(t, 10 * t.baseFlip, 120).catch(() => {}); flashActor(t, "#ffd36b", 420).catch(() => {});
    const h = head(t); addP("hit", { x: h.x, y: h.y - 16, life: 800 / k, draw: (c, p, u) => { const a2 = Math.sin(u * Math.PI); glow(c, p.x, p.y, 22, "255,214,120", a2); c.strokeStyle = `rgba(255,214,120,${a2})`; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, p.y - 12); c.lineTo(p.x + 12, p.y); c.lineTo(p.x, p.y + 12); c.lineTo(p.x - 12, p.y); c.closePath(); c.stroke(); } });
    await wait(600 / k); lean(t, 0, 200).catch(() => {}); } };
DN.phoenix = { name: "Phoenix Dance", hue: 25, rgb: "255,140,60", side: "self", tag: "Until your next turn · fire", tune: () => [DN_RT(), DN_FML(), T("wing", "Wing span (px)", 130, 70, 200, 10)],
  intro: "Fire wings flare open on the dancer's back for one beat, embers fall. Resistance: a fire ring closes at the feet. Your damage becomes fire: a flame catches the weapon hand.",
  run: async (C, a, k) => { const wings = (t, sc) => { hfFront(t, 1000 / k); addP("field", { x: 0, y: 0, life: 1000 / k, draw: (c, p, u) => { const b = { x: OX(t), y: OY(t) - (t.lift || 0) - hgt(t) * .6 }, g = EASE.outCubic(Math.min(1, u * 3)) * (u > .7 ? (1 - u) / .3 : 1), L = tv(C, "wing") * t.s * sc * g;
      c.save(); c.globalCompositeOperation = "lighter"; for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) { const an = -Math.PI / 2 + sd * (.5 + i * .22) + Math.sin(u * 10) * .05 * sd, ln = L * (1 - i * .09);
        c.strokeStyle = `rgba(255,${120 + i * 20},${40 + i * 8},${.75 * g})`; c.lineWidth = (10 - i) * t.s; c.lineCap = "round"; c.beginPath(); c.moveTo(b.x, b.y); c.quadraticCurveTo(b.x + Math.cos(an - sd * .4) * ln * .6, b.y + Math.sin(an - sd * .4) * ln * .6, b.x + Math.cos(an) * ln, b.y + Math.sin(an) * ln); c.stroke(); }
      glow(c, b.x, b.y, L * .6, "255,140,60", .35 * g); c.restore(); } }); for (let i = 0; i < 12; i++) ember("hit", OX(t) + rnd(-50, 50) * t.s, OY(t) - rnd(40, hgt(t)), "255,150,60", { vy: rnd(.02, .08) }); };
    sfx("Fire3", .4); wings(a, 1); await wait(260 / k); dnGate(); sfx("Fire1", .3);
    const cue = (t) => { if (tv(C, "opt") === 0) ring(feet(t), { rgb: "255,140,60", r0: 120, r1: 30, ms: 520 / k, w: 6, s: t.s }); else { const h = hand(t); bloom(h, 50 * t.s, "255,140,60", 420); bbFx("fire_pillar", { x: h.x, y: h.y + 30 * t.s }, t, .35).stop(700 / k); } flashActor(t, "#ffb070", 380).catch(() => {}); };
    cue(a); if (tv(C, "fml")) { const al = hfAllies()[0]; wings(al, .7); cue(al); } await wait(760 / k); } };
DN.satyr = { name: "Satyr Dance", hue: 100, rgb: "120,210,90", side: "foe", tag: "Instant · Weak → Dazed", tune: () => [DN_YES("Weak", "Dazed")],
  intro: "Pan-pipe notes skip from the dancer to the target in a bouncy line. If the target is already Weak, its head spins into Dazed.",
  run: async (C, a, k) => { const t = ORC, m0 = hfMid(a), to = head(t); sfx("Sound1", .4);
    for (let i = 0; i < 6; i++) { wait(i * 70 / k).then(() => { if (i % 2) sfx("Sound2", .2); return fly(m0, { x: to.x + rnd(-20, 20), y: to.y + rnd(-10, 20) }, { ms: 460 / k, arc: 50 + i * 8, draw: (cx) => hfNote(cx, 0, 0, 1.3, "120,210,90", 1, i % 3 === 2 ? 1 : 0) }); }).catch(() => {}); }
    await wait(560 / k); dnGate(); squash(t, 1.06, .94, 90).then(() => squash(t, 1, 1, 140)).catch(() => {}); if (tv(C, "res") === 0) await hfStatus(t, "Dazed"); else await wait(360 / k); } };
DN.yeti = { name: "Yeti Dance", hue: 195, rgb: "160,220,255", side: "self", tag: "Until your next turn · ice", tune: () => [DN_RT(), DN_FML()],
  intro: "The last spin stamps down in a burst of snow and frost. Resistance: an ice ring closes at the feet. Your damage becomes ice: frost crystals form on the weapon hand.",
  run: async (C, a, k) => { const burst = (t) => { const h = bbFx("ice_nova", feet(t), t, .55); wait(900 / k).then(() => h.stop(300)).catch(() => {}); for (let i = 0; i < 16; i++) addP("hit", { x: OX(t) + rnd(-60, 60) * t.s, y: OY(t) - rnd(0, hgt(t)), vx: rnd(-.04, .04), vy: rnd(.03, .09), life: rnd(700, 1200), draw: (c, p, u) => glow(c, p.x, p.y, 5, "235,248,255", Math.sin(u * Math.PI)) }); };
    sfx("SE_JUMPLANDA", .4); sfx("Ice1", .35); squash(a, 1.12, .88, 90).then(() => squash(a, 1, 1, 160)).catch(() => {}); burst(a); await wait(220 / k); dnGate(); sfx("Ice2", .25);
    const cue = (t) => { if (tv(C, "opt") === 0) ring(feet(t), { rgb: "160,220,255", r0: 120, r1: 30, ms: 520 / k, w: 6, s: t.s }); else { const h = hand(t); bloom(h, 46 * t.s, "160,220,255", 420); shards("hit", h, "220,245,255", 10, .3); } flashActor(t, "#bfe8ff", 380).catch(() => {}); };
    cue(a); if (tv(C, "fml")) { const al = hfAllies()[0]; burst(al); cue(al); } await wait(820 / k); } };
const DN_KEYS = Object.keys(DN);

for (const key of DN_KEYS) { const d = DN[key];
  def(key, { status: "approved", who: "zarg", boss: "dan", foes: 1, name: d.name, icon: "i_dan", tag: d.tag, intro: d.intro + " It opens with the same three hop-spins as the dances already in the game.",
    rules: d.side === "foe" ? "No check. The status (or the MP number) is the game's own display; with no effect the target only shrugs." : "No check. Lasts until your next turn; the effect's icon is the game's own.",
    tune: d.tune(), beats: [
      { name: "Hop-spins", note: "the shipped dance base, 0.9 s", run: async (C) => { await dnBase(C, WA(), d.hue, 1); } },
      { name: d.name.replace(" Dance", ""), gate: true, note: "the creature motif", run: async (C) => { await d.run(C, WA(), 1); await wait(240); } },
    ] }); }

// ═════════ the shipped Angel Dance, rebuilt from its game script for the pacing comparison (element kind, hue 48)
def("angelref", { status: "approved", who: "zarg", boss: "danref", foes: 1, name: "Angel Dance (already in the game)", icon: "i_dan", tag: "Reference only · no review needed",
  intro: "This is the dance the game already plays (Angel, Bat, Golem, Griffin, Myrmidon use this element kind with their own colour), rebuilt beat for beat from its script so the new dances can be compared for pace: three hop-spins, then MV 052_powerup_2 in the element's colour.",
  rules: "Shown for timing only. It is not part of this round.", tune: [],
  beats: [
    { name: "Hop-spins", note: "Fall at 0", run: async (C) => { await dnBase(C, WA(), 48, 1); } },
    { name: "Power-up", gate: true, note: "052_powerup_2, Up1", run: async () => { const a = WA(); markGate(); clip("052_powerup_2", { x: OX(a), y: OY(a) - 8 * a.s }, { scale: a.s * .85, filter: "hue-rotate(-7deg)" }); await wait(1200); } },
  ] });

// a looping pixelfx spotlight (front + light layers) on a battler; returns { stop }
function hfSpot(col, a, k = 1) { const f = M.clips["px_spot_" + col + "_front"]; if (!f) return { stop: () => Promise.resolve() }; const sc = hgt(a) * k / (f.h * .55), pt = { x: OX(a), y: OY(a) };
  const L = [clip("px_spot_" + col + "_front", pt, { scale: sc, loop: true, z: 3990 }), clip("px_spot_" + col + "_light", pt, { scale: sc, loop: true, z: 3991, blend: "plus-lighter" })];
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }
// ═════════ Showstopper (Heroic) — 1 FP: up to three different dances, in order, for free.
const SH_NAMES = DN_KEYS.map((k) => DN[k].name);
def("show", { status: "approved", who: "zarg", boss: "dan", foes: 1, name: "Showstopper (Heroic)", icon: "i_dan", tag: "Heroic · 1 Fabula Point · three dances in a row",
  intro: "A Fabula Point spark and a spotlight snaps on the dancer (no cut-in: those stay for Zero Power and crits). The chosen dances play back-to-back at 1.3× speed. Then the curtain: red drapes swing in from the sides, the dancer bows, light applause, and the Curtain Call status lands.",
  rules: "Defaults show the status chain Nightmare → Satyr → Kraken (Weak → Dazed → Slow). Each dance's result follows its own switch (all 'Yes' here).",
  tune: [TO("d1", "First dance", SH_NAMES, DN_KEYS.indexOf("nightmare")), TO("d2", "Second dance", SH_NAMES, DN_KEYS.indexOf("satyr")), TO("d3", "Third dance", SH_NAMES, DN_KEYS.indexOf("kraken")),
    T("spd", "Dance speed (×100)", 130, 100, 180, 5), T("dim", "Stage dim (%)", 45, 0, 80, 5), T("drape", "Curtain hold (ms)", 700, 300, 1400, 20), T("spot", "Spotlight height (% of the body)", 260, 120, 420, 10)],
  beats: [
    { name: "Fabula Point + spotlight", note: "no cut-in", run: async (C) => { const a = WA(); sfx("Fabula_Point", .4); bloom(hfMid(a), 90 * a.s, "255,214,120", 420); twinkles(hfMid(a), { n: 12, r: 60, rgb: "255,214,120" }); await wait(420);
      sfx("Switch1", .45); fdim(tv(C, "dim") / 100, 160, "#0a0612").catch(() => {}); C.spot = hfSpot("amber", a, tv(C, "spot") / 100); await wait(360); } },
    ...[1, 2, 3].map((n) => ({ name: "Dance " + n, gate: n === 1, note: n === 1 ? "1.3× speed, its own motif" : "1.3× speed", run: async (C) => { const key = DN_KEYS[tv(C, "d" + n)], d = DN[key], k = tv(C, "spd") / 100;
      C.cfg.res = 0; C.cfg.opt = C.cfg.opt || 0; C.cfg.fml = 0; if (C.cfg.mp == null) C.cfg.mp = 10; if (C.cfg.fan == null) C.cfg.fan = 120; if (C.cfg.wing == null) C.cfg.wing = 130;
      DN_GATE = n === 1; try { await dnBase(C, WA(), d.hue, k); await d.run(C, WA(), k); } finally { DN_GATE = true; } await wait(120); } })),
    { name: "Curtain Call", note: "drapes, a bow, applause", run: async (C) => { const a = WA(); sfx("SE_manto", .4); const hold = tv(C, "drape");
      addP("screen", { x: 0, y: 0, life: hold + 700, comp: "source-over", draw: (c, p, u0) => { const e = u0 * (hold + 700), k = e < 350 ? EASE.outCubic(e / 350) : e > hold + 350 ? 1 - EASE.sine(Math.min(1, (e - hold - 350) / 350)) : 1, w = 260 * k;
        for (const sd of [0, 1]) { const x0 = sd ? W - w : 0; const g = c.createLinearGradient(x0, 0, x0 + w, 0); g.addColorStop(sd ? 1 : 0, "rgba(120,10,24,.96)"); g.addColorStop(sd ? 0 : 1, "rgba(200,30,50,.86)"); c.fillStyle = g; c.fillRect(x0, 0, w, H);
          c.strokeStyle = "rgba(60,0,10,.5)"; c.lineWidth = 3; for (let i = 1; i < 6; i++) { const x = x0 + w * i / 6; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } }
        c.fillStyle = `rgba(150,16,32,${.95 * k})`; c.fillRect(0, 0, W, 46 * k); } });
      sfx("Applause2", .22); await lean(a, 22 * a.baseFlip, 220); await squash(a, 1.04, .94, 120); await wait(360); squash(a, 1, 1, 160).catch(() => {}); await lean(a, 0, 220); statusBeat(a, "051_powerup_1"); sfx("Bell3", .35);
      if (C.spot) C.spot.stop(300); fdim(0, 400).catch(() => {}); await wait(hold); } },
  ] });

// ═════════ CHANTER — a verse: Key (colour, type, status, Attribute, recovery) × Volume (shape) × Tone (ending).
const CH_KEYS = [["Flame", "fire", "#e8603c", "Shaken", "Might", "HP", "amber"], ["Frost", "ice", "#58b6e8", "Weak", "Insight", "MP", "cyan"], ["Iron", "physical", "#9aa0a8", "Slow", "Willpower", "MP", "cyan"],
  ["Radiance", "light", "#f2d36b", "Shaken", "Willpower", "HP", "amber"], ["Shadow", "dark", "#8a5cc8", "Dazed", "Dexterity", "HP", "violet"], ["Stone", "earth", "#b08850", "Weak", "Might", "MP", "amber"],
  ["Thunder", "bolt", "#c9b13a", "Dazed", "Insight", "HP", "amber"], ["Wind", "air", "#6cc79a", "Slow", "Dexterity", "MP", "green"], ["Hope (Cradle's own)", "dark", "#e07ab8", "Shaken", "Willpower", "HP", "pink"]];
const CH_HIT = { fire: ["003_hit_fire", "Fire1"], ice: ["004_hit_ice", "Ice1"], bolt: ["005_hit_thunder", "Thunder3"], dark: ["101_darkness_one_1", "Darkness1"], light: ["097_light_one_2", "Saint3"], earth: ["086_earth_one_1", "Earth2"], air: ["091_wind_one_1", "Wind4", "feet"], physical: ["001_hit_physical", "SE_BTL_HitBlowM"] };
const CH_ATTR = { Dexterity: "110,230,120", Insight: "90,175,255", Might: "255,90,80", Willpower: "176,110,255" };
const chKey = (C) => { const k = CH_KEYS[tv(C, "key")]; return { name: k[0], type: k[1], rgb: HX(k[2]), st: k[3], attr: k[4], rec: k[5], spot: k[6] }; };
const CH_KEY_T = (v = 0) => TO("key", "Key (colour)", CH_KEYS.map((k) => `${k[0]} · ${k[1]}`), v);
const CH_VOL_T = (v) => TO("vol", "Volume", ["Low · you or one creature", "Medium · every ally", "High · every enemy"], v);
const CH_LOW_T = (v) => TO("low", "Low volume target", ["An ally", "An enemy", "Yourself"], v);
// who a verse reaches: Low = one (ally / enemy / self), Medium = every ally (not the singer), High = every enemy
function chTargets(C) { if (!HF_PAGE) return (HF_GAME && HF_GAME.verse) || TARGETS; const v = tv(C, "vol"); if (v === 1) return hfAllies(); if (v === 2) return hfFoes(); const l = tv(C, "low"); return [l === 0 ? hfAllies()[0] : l === 1 ? ORC : WA()]; }
// the singer: a little lean back, a lyre outline shimmering at the hand, notes rising in the key's colour
async function chSing(C, a, K, { ms = 520 } = {}) { const h = hand(a); sfx("Sound2", .4); lean(a, -9 * a.baseFlip, 200).catch(() => {}); flashActor(a, `rgb(${K.rgb})`, 360).catch(() => {});
  addP("hit", { x: h.x, y: h.y, life: ms + 300, draw: (c, p, u) => { const a2 = Math.sin(u * Math.PI), s = a.s; c.save(); c.globalAlpha = a2; c.strokeStyle = `rgba(${K.rgb},1)`; c.shadowColor = `rgb(${K.rgb})`; c.shadowBlur = 12; c.lineWidth = 3 * s;
    c.beginPath(); c.moveTo(p.x - 14 * s, p.y - 30 * s); c.quadraticCurveTo(p.x - 18 * s, p.y + 4 * s, p.x, p.y + 6 * s); c.quadraticCurveTo(p.x + 18 * s, p.y + 4 * s, p.x + 14 * s, p.y - 30 * s); c.stroke();
    c.beginPath(); c.moveTo(p.x - 16 * s, p.y - 24 * s); c.lineTo(p.x + 16 * s, p.y - 24 * s); c.stroke(); c.lineWidth = 1.2 * s; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(p.x + i * 4 * s, p.y - 24 * s); c.lineTo(p.x + i * 3 * s, p.y + 3 * s); c.stroke(); } c.restore(); } });
  hfNotes(hfMid(a), { n: 7, rgb: K.rgb, r: 34 * a.s, s: 1.1 * a.s, life: 1000 }); await wait(ms); }
// the volume shape; resolves when it reaches the targets
async function chShape(C, a, K, T) { const v = HF_PAGE ? tv(C, "vol") : HF_GAME && HF_GAME.vol != null ? HF_GAME.vol : (T.length > 1 ? (T[0].kind === "enemy" ? 2 : 1) : 0);
  if (v === 0) { const t = T[0], m0 = hfMid(a), to = t === a ? head(a) : center(t), ms = tv(C, "travel");
    if (t === a) { ring(feet(a), { rgb: K.rgb, r0: 90, r1: 20, ms: 420, w: 5, s: a.s }); hfNotes(head(a), { n: 5, rgb: K.rgb, r: 26 * a.s, s: a.s }); sfx("Twine", .3); await wait(380); return; }
    sfx("Twine", .35); addP("hit", { x: m0.x, y: m0.y, life: ms + 300, draw: (c, p, u0) => { const e = u0 * (ms + 300), u = Math.min(1, e / ms), tail = Math.max(0, (e - 220) / ms), a2 = e > ms ? 1 - (e - ms) / 300 : 1;
      c.save(); c.strokeStyle = `rgba(${K.rgb},${.9 * a2})`; c.lineWidth = 5; c.shadowColor = `rgb(${K.rgb})`; c.shadowBlur = 12; c.beginPath(); for (let i = 0; i <= 30; i++) { const s = lerp(tail, u, i / 30), x = lerp(p.x, to.x, s), y = lerp(p.y, to.y, s) - Math.sin(s * Math.PI) * 60 + Math.sin(s * 18 - e / 60) * 9; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
      const hx = lerp(p.x, to.x, u), hy = lerp(p.y, to.y, u) - Math.sin(u * Math.PI) * 60; hfNote(c, hx, hy, 1.3, K.rgb, a2, 0); c.restore(); } });
    await wait(ms); return; }
  if (v === 1) { sfx("Saint1", .3); sfx("Twine", .25); ring(feet(a), { rgb: K.rgb, r0: 40, r1: 420, ms: 620, w: 6, s: 1 });
    for (const [i, t] of T.entries()) wait(160 + i * 90).then(() => { ring(feet(t), { rgb: K.rgb, r0: 20, r1: 100, ms: 460, w: 4, s: t.s }); hfNotes(head(t), { n: 3, rgb: K.rgb, r: 24 * t.s, s: t.s }); }).catch(() => {});
    await wait(420); return; }
  sfx("Wind2", .3); sfx("SE_BTL_HitBlowM", .2); shake(5, 360).catch(() => {}); const m0 = hfMid(a);
  addP("hit", { x: m0.x, y: m0.y, life: 640, draw: (c, p, u) => { const r = 60 + 1100 * EASE.outCubic(u); c.save(); c.strokeStyle = `rgba(${K.rgb},${1 - u})`; c.lineWidth = 14 * (1 - u) + 2; c.shadowColor = `rgb(${K.rgb})`; c.shadowBlur = 16;
    c.beginPath(); c.ellipse(p.x, p.y, r, r * .55, 0, Math.PI * .62, Math.PI * 1.38); c.stroke(); c.strokeStyle = `rgba(255,255,255,${.7 * (1 - u)})`; c.lineWidth = 3; c.beginPath(); c.ellipse(p.x, p.y, r * .92, r * .5, 0, Math.PI * .66, Math.PI * 1.34); c.stroke(); c.restore(); } });
  for (const t of T) { const lag = Math.max(0, Math.min(560, (OX(a) - OX(t)) / 1100 * 640)); wait(lag).then(() => { lean(t, -7 * t.baseFlip, 120).then(() => lean(t, 0, 200)).catch(() => {}); }).catch(() => {}); }
  await wait(420); }
// the seven tone endings, one target at a time (i = index for the stagger)
const CH_TONE = {
  Calm: (C, K, t) => { const res = K.rec === "MP" ? "mp" : "hp"; for (let i = 0; i < 14; i++) addP("hit", { x: OX(t) + rnd(-36, 36) * t.s, y: OY(t) - hgt(t) * 1.25 - rnd(0, 40), vy: rnd(.16, .24), life: rnd(500, 700), draw: (c, p, u) => { c.strokeStyle = `rgba(${K.rgb},${Math.sin(u * Math.PI)})`; c.lineWidth = 2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y + 9); c.stroke(); } });
    sfx("Heal3", .25); wait(300).then(() => { bbFx(res === "mp" ? "gm_mp" : "gm_heal", feet(t), t, .9); if (!(res === "mp" && t === WA())) gameNum(t, tv(C, "amt"), { kind: "gain", resource: res }); }).catch(() => {}); },
  Energetic: (C, K, t) => { sfx("clock_advance", .3); flashActor(t, `rgb(${K.rgb})`, 360).catch(() => {});
    for (let i = 0; i < 6; i++) addP("hit", { x: OX(t) + (i - 2.5) * 16 * t.s, y: OY(t) - hgt(t) * .3, vy: -.16, life: 700 + i * 40, draw: (c, p, u) => { const a2 = Math.sin(u * Math.PI); c.strokeStyle = `rgba(${K.rgb},${a2})`; c.lineWidth = 4; c.beginPath(); c.moveTo(p.x - 9, p.y + 6); c.lineTo(p.x, p.y - 4); c.lineTo(p.x + 9, p.y + 6); c.stroke(); } });
    const h = head(t); addP("hit", { x: h.x, y: h.y - 26, life: 900, draw: (c, p, u) => { const a2 = Math.sin(u * Math.PI); c.strokeStyle = `rgba(255,255,255,${a2})`; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, 13, 0, Math.PI * 2); c.stroke(); c.fillStyle = `rgba(${K.rgb},${a2})`; c.beginPath(); c.moveTo(p.x, p.y); c.arc(p.x, p.y, 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (.25 + .25 * Math.min(1, u * 2))); c.closePath(); c.fill(); } }); },
  Frantic: (C, K, t) => { const [ck, sk, pos] = CH_HIT[K.type]; clip(ck, pos === "feet" ? feet(t) : center(t), { scale: t.s }); sfx(sk, .4); hitReact(t, "normal"); gameNum(t, tv(C, "amt"), { element: K.type }); },
  Haunting: (C, K, t) => { sfx("Darkness3", .25); sfx("Stare", .3); const e = battlerCopy(t, $("ffx"), OX(t) - face(t) * 16 * t.s, OY(t), { h: hgt(t), flip: t.flip, filter: `grayscale(1) brightness(.4) drop-shadow(0 0 8px rgb(${K.rgb}))`, opacity: .55, z: 3400 });
    e.fade(0, 700).then(() => e.remove()).catch(() => e.remove()); ring(feet(t), { rgb: K.rgb, r0: 110, r1: 16, ms: 520, w: 5, s: t.s }); shards("hit", center(t), K.rgb, 10, .45); hfStatus(t, K.st).catch(() => {}); },
  Lively: (C, K, t) => { sfx("Powerup", .3); clip("051_powerup_1", feet(t), { scale: t.s }); twinkles(hfMid(t), { n: 10, r: 46 * t.s, rgb: K.rgb }); flashActor(t, `rgb(${CH_ATTR[K.attr]})`, 460).catch(() => {}); squash(t, 1.05, .95, 100).then(() => squash(t, 1, 1, 160)).catch(() => {}); },
  Menacing: (C, K, t) => { sfx("Stare", .3); sfx(CH_HIT[K.type][1], .15); const h = head(t);
    addP("hit", { x: h.x, y: h.y - 22, life: 1000, comp: "source-over", draw: (c, p, u) => { const k = EASE.outCubic(Math.min(1, u * 3)), a2 = u > .75 ? (1 - u) / .25 : 1, R = lerp(46, 20, k); c.save(); c.globalAlpha = a2; c.fillStyle = `rgba(${K.rgb},.95)`; c.strokeStyle = "rgba(20,0,10,.8)"; c.lineWidth = 1.5;
      c.beginPath(); for (let i = 0; i < 16; i++) { const an = i / 16 * Math.PI * 2 + u * 1.5, r = i % 2 ? R : R * 1.45; c.lineTo(p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .6); } c.closePath(); c.fill(); c.stroke();
      c.globalCompositeOperation = "destination-out"; c.beginPath(); c.ellipse(p.x, p.y, R * .7, R * .42, 0, 0, Math.PI * 2); c.fill(); c.restore(); } }); flashActor(t, "#ff7070", 300).catch(() => {}); },
  Solemn: (C, K, t) => { sfx("Bell3", .35); const h = head(t);
    addP("hit", { x: h.x, y: h.y, life: 1000, draw: (c, p, u) => { const y = p.y - 34 + 20 * EASE.outCubic(Math.min(1, u * 2)), a2 = Math.sin(u * Math.PI); c.save(); c.strokeStyle = `rgba(255,236,170,${a2})`; c.lineWidth = 4; c.shadowColor = "#ffe9a8"; c.shadowBlur = 14; c.beginPath(); c.ellipse(p.x, y, 24 * t.s, 7 * t.s, 0, 0, Math.PI * 2); c.stroke(); c.restore(); } });
    wait(260).then(() => { clip("045_cure_one_1", feet(t), { scale: t.s }); ring(feet(t), { rgb: K.rgb, r0: 30, r1: 100, ms: 600, w: 5, s: t.s }); }).catch(() => {}); },
};
const CH_TONE_TXT = {
  Calm: ["Soft rain", "Rain in the key's colour falls on each target, then the heal (HP, or MP for a mana key). MP never comes back to the singer.", "HP or MP, example", 30, 10, 60, 5],
  Energetic: ["Up-arrows", "Arrows in the key's colour rise off each target and a small clock face ticks one section.", null],
  Frantic: ["Burst hit", "The key's own element hit lands on each target with the damage.", "Damage, example", 20, 10, 50, 1],
  Haunting: ["Dark echo", "A dark echo of each target peels off, the key's colour cracks away (its Resistance is lost) and the key's status lands.", null],
  Lively: ["Sparkle", "The game's buff beat (051_powerup_1 + Powerup) with sparkles; each target glows the key Attribute's colour.", null],
  Menacing: ["Thorn mark", "A thorn ring in the key's colour closes over each target's head: its next damage becomes the key's type.", null],
  Solemn: ["Chime halo", "A gold halo rings above each target (Bell3), the game's cleanse beat (045) and a ring of the key's colour: status cured, Resistance gained.", null],
};
const CH_TONE_DEF = { Calm: [1, 0], Energetic: [1, 0], Frantic: [2, 1], Haunting: [2, 1], Lively: [1, 0], Menacing: [2, 1], Solemn: [1, 0] };
const CH_TONE_KEY = { Calm: 3, Energetic: 7, Frantic: 0, Haunting: 4, Lively: 6, Menacing: 5, Solemn: 1 };
for (const tone of Object.keys(CH_TONE)) { const [end, txt, al, av, amin, amax, ast] = CH_TONE_TXT[tone], [vd, ld] = CH_TONE_DEF[tone];
  def("v_" + tone.toLowerCase(), { status: "approved", who: "hina", boss: "cha", foes: 3, name: "Verse · " + tone, icon: "i_cha", tag: `Magichant · ${end} · any key, any volume`,
    intro: `The singer leans into the verse: a lyre outline shimmers at the hand and notes rise in the key's colour. The volume picks the shape (Low: one ribbon of notes to the target · Medium: a sound ring over every ally · High: a shockwave across every enemy). ${tone}: ${txt}`,
    rules: "Key and Volume are switches: every key colour and every shape plays on every tone. One verse per turn. Numbers and statuses are the game's own.",
    tune: [CH_KEY_T(CH_TONE_KEY[tone]), CH_VOL_T(vd), CH_LOW_T(ld), T("travel", "Low ribbon travel (ms)", 520, 300, 900, 20), T("stag", "Stagger between targets (ms)", 90, 0, 240, 10), ...(al ? [T("amt", al, av, amin, amax, ast)] : [])],
    beats: [
      { name: "The verse", note: "lyre shimmer, notes in the key's colour", run: async (C) => { await chSing(C, WA(), chKey(C)); } },
      { name: "Volume", note: "ribbon · ring · shockwave", run: async (C) => { C.T = chTargets(C); await chShape(C, WA(), chKey(C), C.T); } },
      { name: tone + " · " + end, gate: true, note: "the tone ending on each target", run: async (C) => { const K = chKey(C); markGate(); for (const [i, t] of C.T.entries()) { if (i) await wait(tv(C, "stag")); CH_TONE[tone](C, K, t); } await wait(900); lean(WA(), 0, 200).catch(() => {}); await wait(200); } },
    ] }); }

// ═════════ Theme Song start (once per battle): lights dip, a spotlight, the track crossfades, a ring of notes lingers.
def("theme", { status: "approved", who: "hina", boss: "cha", foes: 1, name: "Theme Song · start", icon: "i_cha", tag: "Once per battle · lights, spotlight, the track",
  intro: "The stage lights dip and a spotlight in the key's colour snaps onto the singer while the theme's track crossfades in (the game's BGM swap; this page plays only the cues). A ring of notes in the key's colour circles the singer and lingers.",
  rules: "Plays when the singer starts their theme at the top of the battle. The lingering ring is shown for the ring time below; in the game it stays for the animation only (the Theme Song icon carries it after).",
  tune: [CH_KEY_T(8), T("dim", "Lights dip (%)", 55, 0, 85, 5), T("ring", "Notes ring time (ms)", 2200, 800, 4000, 100), T("notes", "Notes in the ring", 8, 4, 14, 1), T("spot", "Spotlight height (% of the body)", 260, 120, 420, 10)],
  beats: [
    { name: "Lights dip", note: "the stage darkens", run: async (C) => { fdim(tv(C, "dim") / 100, 380, "#06040c").catch(() => {}); vignette(.4, 380).catch(() => {}); await wait(420); } },
    { name: "Spotlight", gate: true, note: "Bell3, the track crossfades in", run: async (C) => { const a = WA(), K = chKey(C); markGate(); sfx("Switch1", .4); sfx("Bell3", .4);
      C.spot = hfSpot(K.spot, a, tv(C, "spot") / 100); flashActor(a, `rgb(${K.rgb})`, 500).catch(() => {}); lean(a, -6 * a.baseFlip, 260).catch(() => {});
      const n = tv(C, "notes"), L = tv(C, "ring"); for (let i = 0; i < n; i++) addP("hit", { x: OX(a), y: OY(a) - hgt(a) * .5, life: L, draw: (c, p, u) => { const an = i / n * Math.PI * 2 + u * 5, a2 = Math.min(1, u * 6) * (u > .85 ? (1 - u) / .15 : 1);
        hfNote(c, p.x + Math.cos(an) * 70 * a.s, p.y + Math.sin(an) * 22 * a.s + Math.sin(u * 20 + i) * 4, 1.15 * a.s, K.rgb, a2 * (Math.sin(an) > -.2 ? 1 : .45), i % 3 === 2 ? 1 : 0); } });
      ring(feet(a), { rgb: K.rgb, r0: 30, r1: 140, ms: 700, w: 4, s: a.s }); await wait(tv(C, "ring") * .6); } },
    { name: "Lights back", note: "the spotlight fades", run: async (C) => { if (C.spot) C.spot.stop(400); fdim(0, 500).catch(() => {}); vignette(0, 500).catch(() => {}); lean(WA(), 0, 200).catch(() => {}); await wait(tv(C, "ring") * .4 + 200); } },
  ] });

// ═════════ Power Chord — inside the verse: one loud strum, a white chord ring to every ally, a die over each while it lasts.
function chDie(t, ms) { const h = head(t); addP("hit", { x: h.x, y: h.y - 34, life: ms, comp: "source-over", draw: (c, p, u) => { const a2 = Math.min(1, u * 6) * (u > .85 ? (1 - u) / .15 : 1), y = p.y + Math.sin(u * 14) * 3, s = 11;
  c.save(); c.globalAlpha = a2; glow(c, p.x, y, 26, "255,255,255", .5); c.fillStyle = "#fbfbff"; c.strokeStyle = "#3a3a52"; c.lineWidth = 2; c.beginPath(); c.roundRect ? c.roundRect(p.x - s, y - s, s * 2, s * 2, 4) : c.rect(p.x - s, y - s, s * 2, s * 2); c.fill(); c.stroke();
  c.fillStyle = "#c8243c"; for (const [dx, dy] of [[-5, -5], [5, 5], [0, 0], [5, -5], [-5, 5]]) { c.beginPath(); c.arc(p.x + dx, y + dy, 2, 0, Math.PI * 2); c.fill(); } c.restore(); } }); }
def("chord", { status: "approved", who: "hina", boss: "cha", foes: 1, name: "Power Chord", icon: "i_cha", tag: "Inside the verse · ×2 MP or 1 FP · crits on doubles",
  intro: "One loud strum: the singer swings the lyre down, a white flash, and a white chord ring sweeps over every ally. A small die bobs over each ally while the effect lasts (shown here for the hold time).",
  rules: "Plays inside the verse, after the volume shape. No numbers of its own.",
  tune: [T("flash", "White flash (%)", 35, 0, 80, 5), T("hold", "Die hold (ms)", 1400, 600, 3000, 100)],
  beats: [
    { name: "The strum", note: "a hard downswing", run: async (C) => { const a = WA(); await lean(a, -14 * a.baseFlip, 160); sfx("Sound3", .45); sfx("Flash2", .3); await lean(a, 10 * a.baseFlip, 90); flash("#ffffff", tv(C, "flash") / 100, 30, 260).catch(() => {}); shake(4, 220).catch(() => {}); } },
    { name: "Chord ring", gate: true, note: "white ring over every ally, a die on each", run: async (C) => { const a = WA(); markGate(); ring(feet(a), { rgb: "255,255,255", r0: 40, r1: 460, ms: 620, w: 8, s: 1 });
      for (const [i, t] of hfAllies().entries()) wait(120 + i * 80).then(() => { flashActor(t, "#ffffff", 360).catch(() => {}); sfx("BattleCursor_2", .3); chDie(t, tv(C, "hold")); }).catch(() => {});
      await wait(tv(C, "hold") * .7); lean(a, 0, 200).catch(() => {}); await wait(tv(C, "hold") * .3); } },
  ] });
