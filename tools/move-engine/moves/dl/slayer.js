// ═════════ Slayer (Dark Fantasy Atlas) — Protective Strike, Weak Point (mark + cash-in), Exploit / Harvester cues. Loads after head.js.
// HOST-NEUTRAL (move-engine). Zarg casts. Palette = the shipped Slayer look (battle-director/slayer-fx.js: Bane Oils, Giant Killer,
// Lockdown): cold steel, chain blue, a crimson accent for the hunter's mark, MP-blue for Mind Point costs.
// Family opening: the hunter's glint (slGlint), a small steel-white star with a crimson halo at Zarg's eye and a key tick, so every
// Slayer cue reads as one family; each move then does its own thing (shield arc, crosshair notch, traced line, pouch).
// Bane Oils, Giant Killer and Lockdown are shipped (slayer-fx.js) and are not on this page. Wildlife Expert has no battle anim.
// No text, no cut-ins: numbers, MISS and status icons are the game's own (gameNum, statusBeat).
const SL_STEEL = "214,224,240", SL_CHAIN = "110,170,255", SL_CRIMSON = "255,38,60", SL_MP = "90,170,255", SL_GOLD = "255,214,120", SL_WHITE = "245,248,255";
const SL_ALLY3 = ["hina", "keren", "blanche"], SL_ALLY3N = ["Hina", "Keren", "Blanche"];
const SL_STATUS = ["dazed", "shaken", "slow", "weak"], SL_STATUSN = ["Dazed", "Shaken", "Slow", "Weak"];
const slFoe = () => (TF_PAGE ? ORC : tfFoes()[0]) || ORC;
// the ally a move points at: page = the slider's pick, game = TF_GAME.allies[0] (else the move's target)
const slAlly = (C, names = SL_ALLY3) => (TF_PAGE ? ACT[names[tv(C, "ally")]] : tfAllies()[0]) || WA();
// the game's choice (TF_GAME.variant, e.g. "slow") else the page slider
const slVariant = (C, k, names) => { const v = TF_GAME && TF_GAME.variant; const i = typeof v === "string" ? names.indexOf(v) : -1; return i >= 0 ? i : tv(C, k); };
const SL_TP = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const slEye = (a) => ({ x: OX(a) + face(a) * wid(a) * .1, y: OY(a) - (a.lift || 0) - hgt(a) * .8 });
// the spot a ranged shot struck (the foe's front side, chest height); a function so it follows the body
const slSpot = (t) => ({ x: OX(t) + face(t) * wid(t) * .14, y: OY(t) - (t.lift || 0) - hgt(t) * .58 });

// a four-point star (the hunter's glint)
function slStar(c, x, y, r, a, rgb = SL_WHITE) { c.fillStyle = `rgba(${rgb},${a})`; c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r * .22, y); c.lineTo(x, y + r); c.lineTo(x - r * .22, y); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(x - r, y); c.lineTo(x, y + r * .22); c.lineTo(x + r, y); c.lineTo(x, y - r * .22); c.closePath(); c.fill(); }
// family opening: the hunter's glint at the eye. One flourish, no loop.
async function slGlint(C, a = WA()) { const ms = tv(C, "glint") || 240, e = slEye(a); sfx("Key", .22);
  addP("hit", { x: e.x, y: e.y, life: ms, draw: (c, p, u) => { const q = slEye(a), k = Math.sin(u * Math.PI), r = 15 * a.s * k;
    glow(c, q.x, q.y, 22 * a.s * k, SL_CRIMSON, .45 * k); c.save(); c.translate(q.x, q.y); c.rotate(u * .6); slStar(c, 0, 0, r, .95 * k); slStar(c, 0, 0, r * .45, k, SL_STEEL); c.restore(); } });
  await wait(ms * .7); }
// a needle of light that streaks onto a point from a direction (dir = unit vector it comes from)
function slNeedle(q, dir, { L = 170, ms = 200, rgb = SL_STEEL } = {}) {
  addP("hit", { x: q.x, y: q.y, life: ms, draw: (c, p, u) => { const h = EASE.outCubic(Math.min(1, u / .6)), tl = Math.min(1, u * 1.4), a = u > .7 ? (1 - u) / .3 : 1;
    const hx = p.x + dir.x * L * (1 - h), hy = p.y + dir.y * L * (1 - h), tx = p.x + dir.x * L * (1 - tl * .9), ty = p.y + dir.y * L * (1 - tl * .9);
    c.fillStyle = `rgba(${rgb},${.3 * a})`; bladePoly(c, tx + dir.x * 40, ty + dir.y * 40, hx, hy, 9); c.fillStyle = `rgba(255,255,255,${.95 * a})`; bladePoly(c, tx + dir.x * 40, ty + dir.y * 40, hx, hy, 2.5); } }); }

// ── the Weak Point notch: a small crimson crosshair on the struck spot. drawIn = how long it takes to trace in; it then pulses slowly
// (no blinking) until end() fades it, or flare() cracks it open. Page + the mark's own beat; in the game the lasting cue is an aeCue.
function slNotch(t, { drawIn = 320, k = 1, period = 4000 } = {}) { const ctl = { a: 1, fl: 0, t0: null, dead: false }; const R = 15 * t.s * k;
  addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (ctl.dead) { p.dead = true; return; } const ms = p.t, q = slSpot(t);
    const di = Math.min(1, ms / drawIn), pulse = di < 1 ? 1 : .78 + .22 * Math.cos((ms - drawIn) / period * Math.PI * 2), A = ctl.a * pulse, r = R * (1 + ctl.fl * .5);
    glow(c, q.x, q.y, r * 2.2, SL_CRIMSON, (.28 + .5 * ctl.fl) * A);
    c.strokeStyle = `rgba(${SL_CRIMSON},${.95 * A})`; c.lineWidth = 2.6 * t.s; c.lineCap = "round";
    for (let i = 0; i < 4; i++) { const a0 = -Math.PI / 4 + i * Math.PI / 2 + .26, a1 = a0 + (Math.PI / 2 - .52) * di; c.beginPath(); c.arc(q.x, q.y, r, a0, a1); c.stroke(); }
    const tk = EASE.outBack(Math.min(1, Math.max(0, (ms - drawIn * .5) / (drawIn * .5))));
    c.strokeStyle = `rgba(${SL_STEEL},${.9 * A})`; for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2; c.beginPath(); c.moveTo(q.x + Math.cos(an) * r * 1.85 * tk, q.y + Math.sin(an) * r * 1.85 * tk); c.lineTo(q.x + Math.cos(an) * r * 1.2 * tk, q.y + Math.sin(an) * r * 1.2 * tk); c.stroke(); }
    c.fillStyle = `rgba(255,235,238,${A * di})`; c.beginPath(); c.moveTo(q.x, q.y - r * .32); c.lineTo(q.x + r * .2, q.y); c.lineTo(q.x, q.y + r * .32); c.lineTo(q.x - r * .2, q.y); c.closePath(); c.fill(); c.lineCap = "butt"; } });
  ctl.end = (ms = 300) => tween(ms, EASE.out, (v) => { ctl.a = 1 - v; }).then(() => { ctl.dead = true; });
  ctl.flare = (ms = 200) => tween(ms, EASE.in, (v) => { ctl.fl = v; });
  ctl.kill = () => { ctl.dead = true; };
  return ctl; }
// the notch cracking open: crimson burst, steel shards, a ring closing out
function slCrack(C, t, k = 1) { const q = slSpot(t); sfx("Break", .45); sfx("Metal_Shing", .25, 1.25);
  impactRays(q, nP(C, 12), 8 * t.s, 120 * t.s * k, 300, SL_CRIMSON); ring(q, { rgb: SL_CRIMSON, r0: 8 * t.s, r1: 46 * t.s * k, ms: 380, sy: 1, w: 4, layer: "hit" });
  shards("hit", q, SL_CRIMSON, nP(C, 12), .55); shards("hit", q, SL_STEEL, nP(C, 8), .45); sparks(q, nP(C, 8), SL_CRIMSON, .8);
  addP("hit", { x: q.x, y: q.y, life: 260, draw: (c, p, u) => { const a = 1 - u; glow(c, p.x, p.y, 40 * t.s * k * (.6 + u), "255,200,205", .9 * a); slStar(c, p.x, p.y, 26 * t.s * k * (1 - u * .5), a); } });
  flash("#ffd6da", .16, 20, 150).catch(() => {}); }
// the status the cash-in inflicts (the game shows the icon; this is the small beat)
function slStatus(C, t, i) { statusBeat(t);
  if (i === 0) { bbStars(t); sfx("Stare", .35); }
  else if (i === 1) { bbShiver(t).catch(() => {}); bbFalling(C, t, "150,200,255"); sfx("down1", .35); }
  else if (i === 2) { ring(feet(t), { rgb: "176,132,255", r0: 90, r1: 30, ms: 700, w: 6, s: t.s }); bbFalling(C, t, "176,132,255"); squash(t, 1.05, .93, 200).then(() => squash(t, 1, 1, 420)).catch(() => {}); sfx("Down2", .35); }
  else { bbFalling(C, t, "150,130,255"); lean(t, -7, 260).then(() => lean(t, 0, 500)).catch(() => {}); sfx("Down2", .35); } }
// a Mind Point cost on a body (page shows the number; the game prints its own)
function slMp(a, n = 10) { flashActor(a, "#8cc4ff", 300).catch(() => {}); if (TF_PAGE) gameNum(a, n, { kind: "spend", resource: "mp" }); }

// page stand-ins (the game plays these itself)
async function slSiShot(C, a, t, { crit = false, dmg = 16 } = {}) { const q = slSpot(t); lean(a, -5 * a.baseFlip, 140).catch(() => {}); await wait(140); sfx("crossbow", .35);
  await fly(hand(a), q, { ms: 240, arc: 10, ease: EASE.lin, draw: SHAPE.arrow(58, SL_STEEL) }); clip("011_pierce_physical", q, { scale: t.s * .9 * (crit ? 1.15 : 1), z: 4000 }); sfx("wpierce", .4);
  hitReact(t, crit ? "strong" : "normal"); gameNum(t, dmg, { crit }); lean(a, 0, 160).catch(() => {}); await wait(crit ? 420 : 300); }
async function slSiSwing(a, t, { home = false, dmg = 18, num = true } = {}) { await stepIn(a, t, 380, "DashA"); await lean(a, -12 * a.baseFlip, 90); sfx("wswing", .35); await lean(a, 16 * a.baseFlip, 80);
  clip("006_slash_physical", center(t), { scale: t.s, z: 4000 }); sfx("wslash", .45); hitReact(t, "normal"); if (num) gameNum(t, dmg); await wait(220); lean(a, 0, 140).catch(() => {}); if (home) await backHome(a, { quiet: true }); }

// ───────── Protective Strike: after a melee hit, cover an ally as though you took the Guard action
// the shield arc: a curved wall of light on the foes' side of the ally, snapping up from the ground
function slShieldArc(C, al, { snap = 180, stay = 700, k = 1 } = {}) { const life = snap + 260 + stay + 400, R = hgt(al) * .7 * k, span = 1.15, me = WA(), SX = Math.max(.55, (Math.abs(OX(me) - OX(al)) + 34 * al.s) / R);
  addP("hit", { x: 0, y: 0, life, draw: (c, p, u) => { const ms = u * life, cx = OX(al), cy = OY(al) - hgt(al) * .5, side = face(al);
    const g = EASE.outBack(Math.min(1, ms / snap)), set = ms < snap + 260 ? 1 : ms < snap + 260 + stay ? lerp(1, .32, EASE.sine((ms - snap - 260) / stay)) : .32 * (1 - (ms - snap - 260 - stay) / 400);
    const A = Math.max(0, set), half = span * Math.min(1.08, g), mid = side < 0 ? Math.PI : 0, sx = SX;
    const pt = (an, rr = R) => ({ x: cx + Math.cos(an) * rr * sx, y: cy + Math.sin(an) * rr });
    const path = (rr) => { c.beginPath(); for (let i = 0; i <= 28; i++) { const an = mid - half + 2 * half * i / 28, q = pt(an, rr); c[i ? "lineTo" : "moveTo"](q.x, q.y); } };
    c.save(); c.lineCap = "round";
    c.strokeStyle = `rgba(${SL_CHAIN},${.22 * A})`; c.lineWidth = 24 * al.s * .6; path(R); c.stroke();
    c.strokeStyle = `rgba(${SL_CHAIN},${.8 * A})`; c.lineWidth = 8 * al.s * .6; path(R); c.stroke();
    c.strokeStyle = `rgba(${SL_WHITE},${.95 * A})`; c.lineWidth = 2.8 * al.s * .6; path(R); c.stroke();
    c.strokeStyle = `rgba(${SL_STEEL},${.55 * A})`; c.lineWidth = 1.5; path(R * .9); c.stroke();
    c.strokeStyle = `rgba(${SL_STEEL},${.8 * A})`; c.lineWidth = 2; for (let i = 1; i < 8; i++) { const an = mid - half + 2 * half * i / 8, a0 = pt(an, R * .9), a1 = pt(an, R * 1.06); c.beginPath(); c.moveTo(a0.x, a0.y); c.lineTo(a1.x, a1.y); c.stroke(); }
    // one glint runs down the arc right after it snaps up
    const gv = (ms - snap) / 300; if (gv > 0 && gv < 1) { const q = pt(mid - half + 2 * half * EASE.sine(gv)); glow(c, q.x, q.y, 22 * al.s, SL_CHAIN, .8 * Math.sin(gv * Math.PI)); slStar(c, q.x, q.y, 13 * al.s * Math.sin(gv * Math.PI), 1); }
    c.restore(); } });
  return life; }
def("sl_protect", { who: "zarg", boss: "sly", foes: 1, name: "Protective Strike", icon: "ic_protective-strike", tag: "Heroic · after a melee hit, cover one ally as though you took the Guard action (no other Guard benefits)",
  intro: "Zarg's melee hit lands; the follow-through turns into a back-step and a dash to the front of the chosen ally. He plants himself, a pale blue shield arc snaps up round the ally with a guard clang, a glint runs down it, and it settles to a faint shimmer that hands over to the normal Covered look.",
  rules: "The ◆ beat is the shield arc snapping up: that is where the game sets Covered on the ally (melee can't target them until the start of Zarg's next turn). The melee hit before it is the attack's own animation (stand-in on the page).",
  tune: [TO("ally", "Ally covered", SL_ALLY3N, 0), TO("after", "After the cover", ["Zarg goes back to his place", "Zarg stays in front of the ally"], 0), T("glint", "Hunter's glint (ms)", 240, 120, 500, 10),
    T("back", "Back-step (ms)", 200, 100, 400, 10), T("dash", "Dash to the ally (ms)", 340, 180, 700, 10), T("gap", "Stand gap in front of the ally (px)", 78, 30, 120, 2),
    T("snap", "Arc snaps up (ms)", 180, 80, 400, 10), T("size", "Arc size (%)", 100, 70, 150, 5), T("stay", "Arc settles over (ms)", 700, 300, 1600, 20), T("dome", "Guard dome size (%)", 110, 0, 180, 5),
    T("hold", "Hold after (ms)", 400, 150, 1200, 20), SL_TP()],
  beats: [
    ...ccSI("melee hit", async (C) => { await slSiSwing(WA(), slFoe()); }),
    { name: "Back-step", note: "the hunter's glint, the follow-through turns into a back-step", run: async (C) => { const a = WA(), al = slAlly(C); C.al = al;
      slGlint(C, a).catch(() => {}); sfx("DashA", .22); dustBurst(feet(a), { n: nP(C, 6), s: a.s * .7 }); lean(a, -8 * a.baseFlip, tv(C, "back")).catch(() => {});
      await moveActor(a, OX(a) - face(a) * 46 * a.s, OY(a), tv(C, "back"), EASE.out, { hop: 6 }); } },
    { name: "Dash", note: "Zarg dashes to the front of the ally", run: async (C) => { const a = WA(), al = C.al, x = OX(al) + face(al) * tv(C, "gap") * al.s, y = OY(al) + 6;
      sfx("DashA", .45); dustBurst(feet(a), { n: nP(C, 8), s: a.s * .8 }); lean(a, 6 * a.baseFlip, 120).catch(() => {}); await trailMove(a, x, y, tv(C, "dash")); } },
    { name: "Shield arc", gate: true, note: "he plants himself, the shield arc snaps up round the ally with a guard clang", run: async (C) => { const a = WA(), al = C.al, k = tv(C, "size") / 100;
      squash(a, 1.06, .93, 70).then(() => squash(a, 1, 1, 220)).catch(() => {}); lean(a, -4 * a.baseFlip, 90).catch(() => {}); dustBurst(feet(a), { n: nP(C, 10), s: a.s });
      ring(feet(a), { rgb: SL_CHAIN, r0: 20, r1: 110, ms: 420, w: 4, s: a.s }); markGate(); sfx("SE_GUARDC", .5); sfx("Parry", .35);
      const life = slShieldArc(C, al, { snap: tv(C, "snap"), stay: tv(C, "stay"), k }); C.life = life;
      if (tv(C, "dome") > 0) { const d = bbFx("bb_shield", { x: OX(al), y: OY(al) - 4 }, al, 1.2 * tv(C, "dome") / 100); tfStopAfter(d, tv(C, "snap") + 360, 260); }
      const pl = { x: OX(al) + face(al) * hgt(al) * .3 * k, y: OY(al) - hgt(al) * .5 }; sparks(pl, nP(C, 10), SL_STEEL, .8); flash("#dfe8ff", .12, 20, 140).catch(() => {}); flashActor(al, "#cfe0ff", 320).catch(() => {});
      await wait(tv(C, "snap") + 260); lean(a, 0, 160).catch(() => {}); } },
    { name: "Settle", note: "the arc settles to a faint shimmer (the game's Covered look takes over); Zarg goes back or stays", run: async (C) => { const a = WA();
      await wait(tv(C, "stay")); if (tv(C, "after") === 0) await backHome(a, { quiet: true }); await wait(tv(C, "hold")); } },
  ] });

// ───────── Weak Point (1): the mark left by Zarg's ranged hit
def("sl_weakpt", { who: "zarg", boss: "sly", foes: 1, name: "Weak Point · mark", icon: "ic_weak-point", tag: "Heroic · after a ranged hit, 10 MP: leave a weak point on the target for the next creature that hits it",
  intro: "Right after Zarg's ranged hit, the hunter's glint, he pays the Mind Points, and a thin needle of light streaks onto the spot the shot struck. A small crimson crosshair notch traces itself there and stays on the foe, pulsing very slowly, until someone cashes it in.",
  rules: "The ◆ beat is the needle landing: that is where the game marks the target. The ranged hit before it is the attack's own animation (stand-in). The last beat previews the lasting mark (the aeCue on the Weak Point status) for a few seconds.",
  tune: [T("glint", "Hunter's glint (ms)", 240, 120, 500, 10), T("needle", "Needle streaks in (ms)", 200, 100, 400, 10), T("draw", "Notch traces in (ms)", 320, 150, 700, 10),
    T("size", "Notch size (%)", 100, 60, 180, 5), T("period", "Lasting pulse, one breath (ms)", 4000, 2000, 8000, 100), T("linger", "Lasting mark shown on the page (ms)", 2600, 800, 6000, 100),
    T("dmg", "Shot damage shown (page)", 16, 1, 99, 1), T("hold", "Hold after (ms)", 300, 100, 1000, 20), SL_TP()],
  beats: [
    ...ccSI("Zarg's ranged hit", async (C) => { await slSiShot(C, WA(), slFoe(), { dmg: tv(C, "dmg") }); }),
    { name: "Glint", note: "the hunter's glint, the Mind Points are paid", run: async (C) => { const a = WA(); slMp(a); for (let i = 0; i < nP(C, 8); i++) homing("hit", center(a), slEye(a), SL_MP, { ms: 300, arc: 30, r: 3 * a.s }); await slGlint(C, a); } },
    { name: "Mark", gate: true, note: "a needle of light lands on the struck spot; the crimson notch traces in", run: async (C) => { const a = WA(), t = slFoe(), q = slSpot(t), d = { x: OX(a) - q.x, y: slEye(a).y - q.y }, L = Math.hypot(d.x, d.y) || 1;
      sfx("Metal_Shing", .4); slNeedle(q, { x: d.x / L, y: d.y / L }, { L: 170 * t.s * .6, ms: tv(C, "needle") }); await wait(tv(C, "needle") * .6); markGate();
      C.notch = slNotch(t, { drawIn: tv(C, "draw"), k: tv(C, "size") / 100, period: tv(C, "period") }); sparks(q, nP(C, 6), SL_CRIMSON, .5); bbShiver(t, 220).catch(() => {});
      addP("hit", { x: q.x, y: q.y, life: 220, draw: (c, p, u) => slStar(c, p.x, p.y, 22 * t.s * .6 * Math.sin(u * Math.PI), 1) }); await wait(tv(C, "draw")); } },
    { name: "Lasting mark", note: "what the mark looks like while it stays (slow pulse, no blinking); on the page it fades out after a few seconds", run: async (C) => {
      await wait(TF_PAGE ? tv(C, "linger") : 400); if (C.notch) await C.notch.end(TF_PAGE ? 400 : 200); await wait(tv(C, "hold")); } },
  ] });

// ───────── Weak Point (2): a creature hits the marked target and pays 10 MP: the notch cracks open, extra damage + a status
def("sl_weakhit", { who: "zarg", boss: "sly", foes: 1, name: "Weak Point · cash-in", icon: "ic_weak-point", tag: "Heroic · the next hit on the marked target may spend 10 MP: +15 damage (+25 from level 40) and Dazed, Shaken, Slow or Weak",
  intro: "The foe still carries Zarg's crimson notch. An ally's strike lands right on it: they pay the Mind Points, the notch flares and cracks open in a sharp crimson burst with steel shards, the hit's number lands, and the chosen status sets in.",
  rules: "The ◆ beat is the crack: the hit's damage (with the +15 or +25 already in it) lands there and the mark goes away. The status beat right after it is the one the hitter picked. The ally's swing before it is their own attack (stand-in); the notch at the start stands in for the lasting mark.",
  tune: [TO("ally", "Who hits the mark (page)", SL_ALLY3N, 2), TO("st", "Status picked", SL_STATUSN, 0), TO("lvl", "Extra damage", ["+15", "+25 (Slayer level 40+)"], 1),
    T("flare", "Notch flares before it cracks (ms)", 160, 60, 400, 10), T("size", "Burst size (%)", 100, 60, 180, 5), T("stop", "Hit-stop on the crack (ms)", 70, 0, 200, 5),
    T("dmg", "The hit's own damage (page)", 18, 1, 99, 1), T("hold", "Hold after (ms)", 500, 150, 1200, 20), SL_TP()],
  beats: [
    ...ccSI("the mark sits on the foe", async (C) => { C.notch = slNotch(slFoe(), { drawIn: 1 }); await wait(700); }),
    ...ccSI("the ally's strike reaches the foe", async (C) => { const s = ACT[SL_ALLY3[tv(C, "ally")]]; C.st = s; await stepIn(s, slFoe(), 380, "DashA"); await lean(s, -12 * s.baseFlip, 90); sfx("wswing", .35); await lean(s, 16 * s.baseFlip, 80); clip("006_slash_physical", center(slFoe()), { scale: slFoe().s, z: 4000 }); sfx("wslash", .4); }),
    { name: "Crack", gate: true, note: "the hitter pays MP, the notch flares and cracks open, the number lands", run: async (C) => { const t = slFoe(), s = TF_PAGE ? C.st || WA() : WA(), k = tv(C, "size") / 100;
      slMp(s); if (C.notch) await C.notch.flare(tv(C, "flare")); else { ring(slSpot(t), { rgb: SL_CRIMSON, r0: 40 * t.s, r1: 8 * t.s, ms: tv(C, "flare"), sy: 1, w: 3, layer: "hit" }); await wait(tv(C, "flare")); }
      markGate(); if (C.notch) C.notch.kill(); slCrack(C, t, k); hitReact(t, "strong"); shake(5, 200).catch(() => {});
      gameNum(t, tv(C, "dmg") + (slVariant(C, "lvl", ["15", "25"]) ? 25 : 15)); await hitstop(tv(C, "stop")); } },
    { name: "Status", note: "the picked status sets in", run: async (C) => { slStatus(C, slFoe(), slVariant(C, "st", SL_STATUS)); await wait(tv(C, "hold")); } },
    ...ccSI("the ally goes back", async (C) => { if (C.st) { lean(C.st, 0, 120).catch(() => {}); await backHome(C.st, { quiet: true }); } await wait(200); }),
  ] });

// ───────── Exploit (optional cue): +SL against the target for 1 Fabula Point
def("sl_exploit", { who: "zarg", boss: "sly", foes: 1, name: "Exploit", icon: "ic_exploit", tag: "Passive · 1 FP + one of the target's Traits: add SL to the Check against that target",
  intro: "Optional small cue. As the roll resolves, the hunter's glint at Zarg's eye and a thin crimson line traced across the foe's weak side, gone in half a second.",
  rules: "The ◆ beat is the line being traced: where the game adds SL to the result. Pure look, no number. The shot after it is the attack itself (stand-in, optional).",
  tune: [T("glint", "Hunter's glint (ms)", 240, 120, 500, 10), T("trace", "Line traced (ms)", 300, 150, 700, 10), T("len", "Line length (%)", 100, 50, 160, 5), T("fade", "Line fades (ms)", 220, 80, 500, 10),
    TO("then", "Then (page)", ["Nothing (cue only)", "Stand-in: Zarg's shot follows"], 1), T("hold", "Hold after (ms)", 300, 100, 1000, 20)],
  beats: [
    { name: "Glint", note: "the hunter's glint", run: async (C) => { await slGlint(C); } },
    { name: "Trace", gate: true, note: "a thin crimson line traced across the foe's weak side", run: async (C) => { const t = slFoe(), Tr = tv(C, "trace"), F = tv(C, "fade"), life = Tr + F, L = hgt(t) * .5 * tv(C, "len") / 100;
      sfx("Item1", .22); markGate();
      addP("hit", { x: 0, y: 0, life, draw: (c, p, u) => { const ms = u * life, s0 = slSpot(t), a0 = { x: s0.x + face(t) * wid(t) * .1 - L * .25, y: s0.y - L * .45 }, a1 = { x: a0.x + L * .5, y: a0.y + L * .9 };
        const h = EASE.outCubic(Math.min(1, ms / Tr)), A = ms > Tr ? 1 - (ms - Tr) / F : 1, hx = lerp(a0.x, a1.x, h), hy = lerp(a0.y, a1.y, h);
        c.fillStyle = `rgba(${SL_CRIMSON},${.35 * A})`; bladePoly(c, a0.x, a0.y, hx, hy, 8 * t.s * .6); c.fillStyle = `rgba(255,220,225,${.95 * A})`; bladePoly(c, a0.x, a0.y, hx, hy, 2.4 * t.s * .6);
        if (ms < Tr) glow(c, hx, hy, 10 * t.s, SL_CRIMSON, .8); } });
      await wait(life); } },
    ...ccSI("Zarg's shot follows", async (C) => { if (tv(C, "then") !== 1) { await wait(10); return; } await slSiShot(C, WA(), slFoe(), { dmg: 17 }); }),
    { name: "Hold", note: "", run: async (C) => { await wait(tv(C, "hold")); } },
  ] });

// ───────── Harvester (optional cue): on a critical Accuracy Check, you or a creature of your choice regains 1 IP
// a small leather pouch with a gold tie (drawn at 0,0, size k)
const slPouch = (k) => (c, p) => { c.rotate(-(p.ang || 0) + Math.sin((p.t || 0) / 90) * .25); glow(c, 0, 0, 18 * k, SL_GOLD, .35);
  c.globalCompositeOperation = "source-over"; c.fillStyle = "rgb(139,94,52)"; c.strokeStyle = "rgb(70,44,24)"; c.lineWidth = 1.6; c.beginPath(); c.ellipse(0, 3 * k, 8 * k, 7.5 * k, 0, 0, Math.PI * 2); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-4 * k, -4 * k); c.lineTo(-7 * k, -10 * k); c.lineTo(-2 * k, -7 * k); c.lineTo(0, -11 * k); c.lineTo(2 * k, -7 * k); c.lineTo(7 * k, -10 * k); c.lineTo(4 * k, -4 * k); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = `rgb(${SL_GOLD})`; c.fillRect(-5 * k, -5.5 * k, 10 * k, 2.4 * k); c.fillStyle = "rgba(255,230,190,.55)"; c.beginPath(); c.ellipse(-3 * k, 1 * k, 2.2 * k, 3 * k, -.4, 0, Math.PI * 2); c.fill(); };
def("sl_harvest", { who: "zarg", boss: "sly", foes: 1, name: "Harvester", icon: "ic_harvester", tag: "Heroic · a critical Accuracy Check: you or a creature of your choice regains 1 Inventory Point",
  intro: "Optional small cue. On Zarg's critical hit, a small leather pouch pops off the foe and arcs into the chosen ally's hands with an item-get sparkle.",
  rules: "The ◆ beat is the pouch arriving: where the game gives the Inventory Point. The critical hit before it is the attack's own animation (stand-in).",
  tune: [TO("ally", "Who gets the IP", ["Zarg", "Hina", "Keren", "Blanche"], 1), T("pop", "Pouch pops up (ms)", 240, 120, 500, 10), T("arc", "Arc to the ally (ms)", 560, 300, 1000, 20),
    T("high", "Arc height (px)", 60, 0, 200, 5), T("size", "Pouch size (%)", 100, 60, 180, 5), T("hold", "Hold after (ms)", 500, 150, 1200, 20), SL_TP()],
  beats: [
    ...ccSI("Zarg's critical hit", async (C) => { await slSiShot(C, WA(), slFoe(), { crit: true, dmg: 31 }); }),
    { name: "Pop", note: "a pouch pops off the foe", run: async (C) => { const t = slFoe(), q = slSpot(t), k = 3.4 * t.s * .6 * tv(C, "size") / 100; C.k = k;
      sfx("wood_pop_a", .45); sparks(q, nP(C, 6), SL_GOLD, .5); C.top = { x: q.x + 14 * t.s, y: q.y - 34 * t.s };
      await fly(q, C.top, { ms: tv(C, "pop"), ease: EASE.outCubic, draw: slPouch(k) }); } },
    { name: "Catch", gate: true, note: "it arcs into the ally's hands, item-get sparkle", run: async (C) => { const names = ["zarg", "hina", "keren", "blanche"];
      const r = TF_PAGE ? ACT[names[tv(C, "ally")]] : tfAllies()[0] || WA(), h = hand(r);
      await fly(C.top, h, { ms: tv(C, "arc"), arc: tv(C, "high"), ease: EASE.sine, draw: slPouch(C.k) }); markGate();
      sfx("Item1", .4); twinkles(h, { n: nP(C, 8), r: 30 * r.s, rgb: SL_GOLD }); ring(h, { rgb: SL_GOLD, r0: 6, r1: 44 * r.s, ms: 420, sy: .6, w: 3, layer: "hit" }); flashActor(r, "#ffe7a8", 360).catch(() => {});
      squash(r, 1.04, .96, 90).then(() => squash(r, 1, 1, 220)).catch(() => {}); if (TF_PAGE) gameNum(r, 1, { kind: "gain", resource: "ip" }); await wait(tv(C, "hold")); } },
  ] });
