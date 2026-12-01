// ═════════ Core martial classes · ATTACK TAKEOVERS (round 2) — HOST-NEUTRAL (move-engine)
// Rule (approved 2026-12-02): one attack = one run-up. An accepted move replaces the weapon's normal attack animation.
// Slots: WIND-UP (Counterattack > Bladestorm, Barrage) → STRIKE (Breach > Bone Crusher / Warning Shot > Tempest Strike) ; INTERRUPT (Crossfire).
// Two moves in one slot: the fixed list decides; the loser plays only its impact effect right after the hit.
// The pieces below are shared, so a combined attack is the same code as the single moves.
// Weapon looks = action-anim-rules.js CATEGORY (the game's own clip, size and sounds per category). On the page the first
// slider picks one; the port reads the swung weapon.
const BB_MELEE = [
  { name: "Sword", clip: "006_slash_physical", scale: 1, hit: "wslash", swing: "wswing", cut: true, len: 1 },
  { name: "Heavy (axe, hammer)", clip: "001_hit_physical", scale: 1.25, hit: "wblowm", swing: "wswing", heavy: true, cut: false, len: .8 },
  { name: "Spear", clip: "011_pierce_physical", scale: 1, hit: "wpierce", swing: "wswing", thrust: true, cut: true, len: .8 },
];
const BB_RANGED = [
  { name: "Bow", clip: "011_pierce_physical", scale: .9, hit: "wpierce", shot: "crossbow", bow: true },
  { name: "Firearm", clip: "111_shoot_normal", scale: .9, hit: "wpierce", shot: "gunshot" },
];
const bbMelee = (C) => (BB_PLAN && BB_PLAN.wpn) || BB_MELEE[tv(C, "wpn")] || BB_MELEE[0];
const bbRanged = (C) => (BB_PLAN && BB_PLAN.wpn) || BB_RANGED[tv(C, "wpn")] || BB_RANGED[0];
const RES_MULTI = ["All hit", "The second target is missed", "Critical", "All miss"];
const RES_ONE = ["Hit", "Critical", "Miss"];
// every target's result, once: the game's, else the page slider's
function bbResults(C, list, multi) { const m = tv(C, "res");
  return list.map((t, i) => moveCheck(t, () => (multi ? { hit: m === 0 || m === 2 || (m === 1 && i === 0), crit: m === 2 } : { hit: m !== 2, crit: m === 1 }))); }
const bbAnyHit = (R) => R.some((r) => r.hit);
// the weapon lands on one target: its own clip and sound, a number (null = no damage), or MISS
function bbLand(t, r, w, dmg, { tier = "normal", rot = 0 } = {}) {
  if (!r.hit) { gameNum(t, 0, { kind: "miss" }); slide(t, -face(t) * 16 * t.s, 80, t.dy).then(() => slide(t, 0, 160, t.dy)).catch(() => {}); return; }
  clip(w.clip, center(t), { scale: t.s * w.scale * (r.crit ? 1.15 : 1), z: 4000, rot, filter: w.tint || "" }); sfx(w.hit, .4); if (w.el) sfx("el_" + w.el, .35);
  if (dmg != null) gameNum(t, dmg, { crit: r.crit }); hitReact(t, r.crit ? "strong" : tier); }
// a spot in front of everyone the swing reaches
function bbReach(list) { const f = list.map((t) => front(t, 92)); return { x: Math.max(...f.map((p) => p.x)), y: f.reduce((s, p) => s + p.y, 0) / f.length }; }
async function bbRunTo(a, list, ms) { sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const p = bbReach(list); await trailMove(a, p.x, p.y, ms); }
// nothing was hit: the weapon's normal attack, missing (the game never starts the takeover here; the page shows what you get)
async function bbPlainMiss(a, list, w, ranged) {
  if (ranged) { await lean(a, -5 * a.baseFlip, 160); sfx(w.shot, .4); if (w.bow) await Promise.all(list.map((t) => fly(hand(a), { x: center(t).x - 60, y: center(t).y - 50 }, { ms: 260, draw: SHAPE.arrow(60) }))); else { muzzle(a, .6); tracer(hand(a), { x: center(list[0]).x - 60, y: center(list[0]).y - 40 }); await wait(90); } }
  else { await bbRunTo(a, list, 340); await lean(a, -10 * a.baseFlip, 80); sfx(w.swing, .35); await lean(a, 16 * a.baseFlip, 80); }
  for (const t of list) bbLand(t, { hit: false }, w, 0); await wait(380); lean(a, 0, 140).catch(() => {}); if (!ranged) await backHome(a, { quiet: true }); await wait(300); }

// ── WIND-UPS ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Bladestorm: the weapon whirls round the body
async function bbStormWindup(C, turns, gap, size) { const a = WA(); sfx("wind7", .3); squash(a, 1.07, .92, 180).catch(() => {}); edgeGlint(a, { ms: 300 }); await wait(240); squash(a, 1, 1, 120).catch(() => {});
  for (let i = 0; i < turns; i++) { sfx(i % 2 ? "swingf" : "swingd", .5); bbFx("bb_spin", feet(a), a, .95 * size, { rate: 1.15 }); lean(a, (i % 2 ? -10 : 10) * a.baseFlip, 110).catch(() => {});
    ring(feet(a), { rgb: BB_STEEL, r0: 20, r1: 150, ms: 480, w: 5, s: a.s }); dustBurst(feet(a), { n: nP(C, 10), s: a.s }); await wait(gap); }
  lean(a, 0, 140).catch(() => {}); }
// Barrage: several shots are readied at once
async function bbBarrageWindup(C, n, ms) { const a = WA(), h = hand(a); sfx("stare", .3); lean(a, -6 * a.baseFlip, 240).catch(() => {}); fdim(.28, 240, "#080a14").catch(() => {});
  for (let i = 0; i < n; i++) { const off = { x: face(a) * (18 + (i % 2) * 10) * a.s, y: (i - (n - 1) / 2) * 17 * a.s }; sfx("key", .22);
    addP("hit", { x: h.x + off.x, y: h.y + off.y, life: ms - i * (ms / n) * .7 + 120, draw: (c, p, u) => { const k = Math.min(1, u * 5) * (u > .85 ? (1 - u) / .15 : 1); glow(c, p.x, p.y, 16 * a.s, BB_GOLD, .8 * k); c.fillStyle = `rgba(255,250,225,${k})`; bladePoly(c, p.x - 22 * a.s, p.y, p.x + 22 * a.s, p.y, 6 * a.s); } });
    await wait(ms / n * .7); }
  await wait(ms * .3); fdim(0, 200).catch(() => {}); lean(a, 0, 120).catch(() => {}); }

// ── SHOTS ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// a monster's shot of no particular kind: a small, soft energy particle with a short tapered tail
const ENERGY = "196,188,255";
const energyMote = (s) => (c, p) => { const b = 1 + Math.sin(p.t / 55) * .12; c.globalCompositeOperation = "lighter"; c.fillStyle = `rgba(${ENERGY},.3)`; bladePoly(c, 4 * s, 0, -44 * s, 0, 11 * s); glow(c, 0, 0, 24 * s * b, ENERGY, .55); glow(c, 0, 0, 10 * s * b, "255,255,255", .95);
  for (let i = 0; i < 3; i++) { const u = (p.t / 260 + i / 3) % 1; glow(c, -u * 40 * s, Math.sin(p.t / 90 + i * 2.1) * 6 * s * u, 4 * s * (1 - u), ENERGY, .8 * (1 - u)); } };
// one shot to a point, with the weapon's own look; resolves when it arrives
async function bbShot(a, w, q, k = 0) { const p = hand(a); if (w.bow) { sfx("crossbow", .35); await fly({ x: p.x, y: p.y + k }, q, { ms: 260, arc: 12 + Math.abs(k), ease: EASE.lin, draw: SHAPE.arrow(58, BB_GOLD) }); }
  else if (w.thrown) { sfx("wswing", .35); await fly({ x: p.x, y: p.y + k }, q, { ms: 340, arc: 40, spin: .35, ease: EASE.lin, draw: SHAPE.axe(.55) }); }
  else { sfx("gunshot", .4); muzzle(a, .45); tracer({ x: p.x, y: p.y + k }, q, BB_GOLD, 170); await wait(90); } }

// ── IMPACT EFFECTS (what is left to show after the hit; also all a losing move shows) ────────────────────────────────
// a ring of small stars, strength drained in falling lines, or blue motes torn loose
function bbStars(t, ms = 1200) { const h = head(t); for (let i = 0; i < 5; i++) addP("hit", { x: h.x, y: h.y, life: ms, i, draw: (c, p, u) => { const an = u * 9 + p.i * Math.PI * 2 / 5, r = wid(t) * .3, x = p.x + Math.cos(an) * r, y = p.y + Math.sin(an) * r * .32, s = 7 * t.s; c.globalAlpha = u > .8 ? (1 - u) / .2 : Math.min(1, u * 6); glow(c, x, y, s * 2.4, "255,226,120", .8); c.fillStyle = "#fff6c8"; c.beginPath();
  for (let k = 0; k < 10; k++) { const rr = k % 2 ? s * .45 : s, q = -Math.PI / 2 + k * Math.PI / 5; c[k ? "lineTo" : "moveTo"](x + Math.cos(q) * rr, y + Math.sin(q) * rr); } c.closePath(); c.fill(); } }); }
function bbFalling(C, t, rgb) { for (let i = 0; i < nP(C, 14); i++) addP("hit", { x: center(t).x + rnd(-.4, .4) * wid(t), y: head(t).y + rnd(0, 30), vy: rnd(.12, .26), life: rnd(600, 1000), L: rnd(16, 34) * t.s, draw: (c, p, u) => { c.strokeStyle = `rgba(${rgb},${.85 * (1 - u)})`; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y + p.L); c.stroke(); } }); }
function bbMotes(C, t, mp) { for (let i = 0; i < nP(C, 14); i++) addP("hit", { x: center(t).x + rnd(-.25, .25) * wid(t), y: center(t).y + rnd(-.2, .2) * hgt(t), vx: rnd(-.12, .12), vy: rnd(-.26, -.08), drag: .985, life: rnd(700, 1200), r: rnd(3, 6) * t.s, draw: (c, p, u) => glow(c, p.x, p.y, p.r * 3, BB_BLUE, .9 * (1 - u)) }); gameNum(t, mp, { resource: "mp" }); }
async function bbShiver(t, ms = 480) { const n = 6, st = ms / n; for (let i = 0; i < n; i++) await slide(t, (i % 2 ? -5 : 5) * t.s * (1 - i / n), st, t.dy); await slide(t, 0, 50, t.dy); }
// take: 0 Dazed · 1 Weak · 2 MP
// played: sounds this attack already used (a losing move does not repeat them)
function bbBoneEffect(C, list, take, mp, played = []) { for (const t of list) { if (take === 0) bbStars(t); else if (take === 1) { bbFalling(C, t, "150,130,255"); lean(t, -7, 260).then(() => lean(t, 0, 500)).catch(() => {}); } else bbMotes(C, t, mp); if (take !== 2) clip("054_powerdown_1", feet(t), { scale: t.s * .9 }); }
  const snd = ["stare", "down2", "absorb1"][take] || "down2"; if (!played.includes(snd)) sfx(snd, .45); }
// take: 0 Shaken · 1 Slow · 2 MP
function bbWarnEffect(C, list, take, mp) { for (const t of list) { if (take === 0) { bbShiver(t).catch(() => {}); bbFalling(C, t, "150,200,255"); } else if (take === 1) { ring(feet(t), { rgb: BB_VIOLET, r0: 90, r1: 30, ms: 700, w: 6, s: t.s }); bbFalling(C, t, "176,132,255"); squash(t, 1.05, .93, 200).then(() => squash(t, 1, 1, 420)).catch(() => {}); } else bbMotes(C, t, mp); if (take !== 2) clip("054_powerdown_1", feet(t), { scale: t.s * .9 }); }
  sfx(["down1", "down2", "absorb1"][take] || "down2", .45); }

// ── STRIKES ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Bone Crusher: the crushing blow on everyone hit; the missed are simply missed
async function bbBoneBlow(C, a, list, R, w) { const hit = list.filter((t, i) => R[i].hit);
  lean(a, -16 * a.baseFlip, 240).catch(() => {}); await liftTo(a, 16 * a.s, 240); edgeGlint(a, { ms: 260, rgb: BB_GOLD }); await wait(tv(C, "hold"));
  sfx(w.swing, .35); liftTo(a, 0, 70).catch(() => {}); await lean(a, 22 * a.baseFlip, 80); markGate(); sfx("blowL", .6); sfx("earth1", .25); flash("#fff", .3, 25, 130).catch(() => {}); shake(tv(C, "shk"), 320).catch(() => {});
  list.forEach((t, i) => bbLand(t, R[i], w, null, { tier: "strong" }));
  for (const t of hit) { bbFx("bb_blunt", { x: center(t).x, y: center(t).y + hgt(t) * .2 }, t, .75); crack(feet(t), t.s); dustBurst(feet(t), { n: nP(C, 12), s: t.s }); squash(t, 1.1, .86, 70).then(() => squash(t, 1, 1, 260)).catch(() => {}); }
  await hitstop(tv(C, "stop")); return hit; }
// Breach: the thrust, the guard, the break
async function bbBreachStrike(C, a, t, r, w, take) { const c = center(t), z = tv(C, "zoom") / 100;
  sfx("stare", .3); reticle(c, { r0: 70 * t.s, r1: 14 * t.s, ms: tv(C, "hold"), rgb: BB_STEEL, hold: 80 }); lean(a, -10 * a.baseFlip, 220).catch(() => {}); await wait(tv(C, "hold"));
  if (z > 1) FCAM.to({ x: c.x, y: c.y, z, r: 0 }, 180, EASE.out).catch(() => {});
  sfx(w.swing, .35); lean(a, 16 * a.baseFlip, 70).catch(() => {}); await slide(a, a.dx + face(a) * 20 * a.s, 70, a.dy); slashSheet(c, 0, { L: hgt(t) * .55, w: 14 * t.s, rgb: BB_STEEL, ms: 240 }); markGate(); bbLand(t, r, w, null);
  const burst = take === 2 ? null : guardBreak(t, { shield: take === 0, rgb: take === 0 ? "190,208,232" : "214,190,150", n: nP(C, 22) }); flash("#fff", .25, 20, 120).catch(() => {}); await hitstop(tv(C, "stop"));
  sfx(take === 2 ? "down1" : "crash", .6); if (burst) { burst(); sfx("crack", .45); } shake(tv(C, "shk"), 300).catch(() => {}); hitReact(t, "strong");
  if (take === 2) { impactRays(c, nP(C, 12), 10, 130 * t.s, 420, BB_RED); ring(c, { rgb: BB_RED, r0: 60 * t.s, r1: 18 * t.s, ms: 600, sy: 1, w: 4, layer: "hit" }); for (let i = 0; i < nP(C, 16); i++) ember("hit", c.x + rnd(-20, 20), c.y + rnd(-26, 26), BB_RED, { life: rnd(700, 1200) }); }
  clip("054_powerdown_1", feet(t), { scale: t.s * .9 }); }
// Warning Shot: each shot grazes its mark, no wound
async function bbWarnShots(C, a, list, R, w, per) { const jobs = []; let gate = false;
  for (let n = 0; n < per; n++) for (let i = 0; i < list.length; i++) { const t = list[i], c = center(t), side = (n % 2 ? 1 : -1);
    const q = R[i].hit ? { x: c.x + side * wid(t) * .3, y: c.y - hgt(t) * .12 + n * 10 } : { x: c.x - 80, y: c.y - 60 };
    jobs.push((async () => { await bbShot(a, w, q, (n - (per - 1) / 2) * 8); if (!gate) { gate = true; markGate(); }
      if (R[i].hit) { bbFx("bb_spark", { x: q.x, y: q.y + 14 }, t, .5); sparks(q, nP(C, 6), BB_GOLD, .7); if (n === 0) { sfx(w.hit, .3); hitReact(t, "normal"); } } else if (n === 0) bbLand(t, R[i], w, 0); })());
    slide(a, -face(a) * 9, 60, a.dy).then(() => slide(a, 0, 120, 0)).catch(() => {}); await wait(tv(C, "gap")); }
  await Promise.all(jobs); return list.filter((t, i) => R[i].hit); }

// ═════════ the moves
const TW_M = () => TO("wpn", "Weapon", BB_MELEE.map((w) => w.name), 0), TW_R = () => TO("wpn", "Weapon", BB_RANGED.map((w) => w.name), 0), TP = () => T("parts", "Particle density (%)", 100, 0, 250, 10);

def("bladestorm", { status: "approved", who: "blanche", boss: "wm", foes: 2, name: "Bladestorm", icon: "i_bladestorm", tag: "Wind-up · replaces the attack · one more target",
  intro: "The weapon whirls round the body, one run-up, then a single wide sweep that passes through every target. One attack from start to end.",
  rules: "With another move on the same attack, only the whirl plays and that move owns the strike.",
  tune: [TW_M(), TO("res", "Result", RES_MULTI, 0), T("turns", "Whirls", 2, 1, 3, 1), T("gap", "Time between whirls (ms)", 280, 160, 600, 10), T("size", "Whirl size (%)", 115, 60, 200, 5), T("sweep", "Sweep time between targets (ms)", 110, 40, 300, 10), T("dmg", "Damage, example", 18, 5, 80, 1), TP()],
  beats: [
    { name: "Whirl", note: "at home", run: async (C) => { C.L = foeList(); C.R = bbResults(C, C.L, true); await bbStormWindup(C, tv(C, "turns"), tv(C, "gap"), tv(C, "size") / 100); } },
    { name: "One run-up", run: async (C) => { await bbRunTo(WA(), C.L, 380); } },
    { name: "The sweep", gate: true, note: "one arc through everyone", run: async (C) => { const a = WA(), w = bbMelee(C), L = C.L; await lean(a, -18 * a.baseFlip, 110); sfx("swingf", .5); sfx("wind4", .3); bbFx("bb_spin", feet(a), a, 1.5 * tv(C, "size") / 100, { rate: 1.25 }); lean(a, 24 * a.baseFlip, 120).catch(() => {}); await wait(90); markGate();
      for (let i = 0; i < L.length; i++) { const t = L[i]; slashSheet(center(t), -.25, { L: hgt(t) * .85, w: 24 * t.s, rgb: BB_STEEL, ms: 300 }); bbLand(t, C.R[i], w, tv(C, "dmg")); if (C.R[i].hit) { sparks(center(t), nP(C, 8), BB_STEEL, .9); if (!i) npcBar(t, 240, 240 - tv(C, "dmg"), 240); } shake(w.heavy ? 6 : 4, 140).catch(() => {}); await wait(tv(C, "sweep")); } await wait(360); } },
    { name: "Back", run: async () => { lean(WA(), 0, 120).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

def("bone", { status: "approved", who: "blanche", boss: "wm", foes: 2, name: "Bone Crusher", icon: "i_bone", tag: "Strike · replaces the attack · no damage",
  intro: "One run-up, weapon high, one crushing blow. No wound opens; what breaks depends on the choice made on the card.",
  rules: "Missed targets show MISS and get nothing. If everything is missed the move does not fire and the normal attack plays (pick All miss to see it).",
  tune: [TO("take", "The choice", ["Dazed", "Weak", "Lose Mind Points"], 0), TW_M(), TO("res", "Result", RES_MULTI, 0), T("hold", "Wind-up hold (ms)", 220, 60, 700, 10), T("stop", "Freeze on the blow (ms)", 120, 0, 400, 10), T("shk", "Shake (px)", 9, 0, 24, 1), T("mp", "MP lost, example (SL × 10)", 40, 10, 40, 10), TP()],
  beats: [
    { name: "One run-up", run: async (C) => { C.L = foeList(); C.R = bbResults(C, C.L, true); C.none = !bbAnyHit(C.R); if (C.none) { await bbPlainMiss(WA(), C.L, bbMelee(C)); return; } await bbRunTo(WA(), C.L, 400); } },
    { name: "The blow", gate: true, note: "thud, floor crack", run: async (C) => { if (C.none) return; C.hit = await bbBoneBlow(C, WA(), C.L, C.R, bbMelee(C)); } },
    { name: "What it broke", run: async (C) => { if (C.none) return; bbBoneEffect(C, C.hit, bbTake("bone", ["dazed", "weak", "mp"], C), tv(C, "mp")); await wait(900); } },
    { name: "Back", run: async (C) => { if (C.none) return; lean(WA(), 0, 120).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(250); } },
  ] });

def("breach", { status: "approved", who: "blanche", boss: "wm", foes: 1, name: "Breach", icon: "i_breach", tag: "Strike · replaces the free attack it grants",
  intro: "One run-up, one thrust at the weak point. The guard flashes into view, cracks and gives way.",
  rules: "First on the strike list: nothing takes the strike away from Breach. On a miss the normal attack plays.",
  tune: [TO("take", "The choice", ["Destroy the shield", "Destroy the armour", "Expose"], 0), TW_M(), TO("res", "Result", RES_ONE, 0), T("hold", "Aim hold (ms)", 320, 80, 800, 10), T("stop", "Freeze on the crack (ms)", 200, 0, 500, 10), T("zoom", "Camera push (%)", 112, 100, 140, 1), T("shk", "Shake (px)", 7, 0, 24, 1), TP()],
  beats: [
    { name: "One run-up", run: async (C) => { C.L = [ORC]; C.R = bbResults(C, C.L); C.none = !bbAnyHit(C.R); if (C.none) { await bbPlainMiss(WA(), C.L, bbMelee(C)); return; } await bbRunTo(WA(), C.L, 420); } },
    { name: "Thrust and break", gate: true, run: async (C) => { if (C.none) return; await bbBreachStrike(C, WA(), ORC, C.R[0], bbMelee(C), bbTake("breach", ["shield", "armor", "expose"], C)); await wait(760); } },
    { name: "Back", run: async (C) => { if (C.none) return; FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 420, EASE.sine).catch(() => {}); lean(WA(), 0, 120).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

def("tempest", { status: "approved", who: "blanche", boss: "wh", foes: 1, name: "Tempest Strike", icon: "i_tempest", tag: "Strike · Heroic · a Multi attack on one creature",
  intro: "Every strike the attack could have spread out falls on one creature. The more Multi the attack has, the more cuts you see; one great cross lands the single damage number.",
  rules: "Last on the strike list: if a no-damage move is on the same attack, that move owns the strike.",
  tune: [TO("multi", "The attack's Multi", ["Multi 2", "Multi 3"], 1), T("per", "Cuts per Multi", 2, 1, 4, 1), TW_M(), TO("res", "Result", RES_ONE, 0), T("gap", "Time between cuts (ms)", 120, 70, 320, 5), T("hold", "Held breath (ms)", 260, 0, 700, 10), T("stop", "Freeze on the last cut (ms)", 130, 0, 400, 10), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("zoom", "Camera push (%)", 114, 100, 145, 1), T("shk", "Shake (px)", 11, 0, 26, 1), T("dmg", "Damage, example", 38, 5, 120, 1), TP()],
  beats: [
    { name: "Focus", run: async (C) => { const a = WA(); C.r = bbResults(C, [ORC])[0]; fdim(tv(C, "dim") / 100, 320, "#070a14").catch(() => {}); sfx("wind7", .4); edgeGlint(a, { ms: 420 }); windWisps(hand(a), { n: nP(C, 12), r: 150 * a.s, rgb: BB_STEEL, ms: 520 }); await wait(480); } },
    { name: "One run-up, the storm", note: "cuts from every side", run: async (C) => { const a = WA(), t = ORC, w = bbMelee(C), n = ((BB_PLAN && BB_PLAN.multi) || tv(C, "multi") + 2) * tv(C, "per"), c = center(t), z = tv(C, "zoom") / 100; await stepIn(a, t, 340, "dash"); if (z > 1) FCAM.to({ x: c.x, y: c.y, z, r: 0 }, n * tv(C, "gap") + 200, EASE.sine).catch(() => {});
      for (let i = 0; i < n; i++) { const an = w.thrust ? rnd(-.25, .25) : -.6 + i * 2.4, j = { x: c.x + rnd(-14, 14) * t.s, y: c.y + rnd(-22, 22) * t.s }; sfx(i % 2 ? "swingf" : "swingd", .38); lean(a, (i % 2 ? -12 : 14) * a.baseFlip, 60).catch(() => {}); afterimage(a, { opacity: .35, ms: 220 });
        slashSheet(j, an, { L: hgt(t) * .7, w: (w.heavy ? 26 : 18) * t.s, rgb: BB_STEEL, ms: 260 }); if (C.r.hit) { sparks(j, nP(C, 5), BB_STEEL, .7); hitReact(t, "normal"); } shake(3, 90).catch(() => {}); await wait(tv(C, "gap")); }
      sfx("wind4", .3); lean(a, -18 * a.baseFlip, 180).catch(() => {}); edgeGlint(a, { ms: 240 }); await wait(tv(C, "hold")); } },
    { name: "The last cut", gate: true, note: "one cross, one number", run: async (C) => { const a = WA(), t = ORC, w = bbMelee(C), c = center(t); await lean(a, 22 * a.baseFlip, 80); sfx("slashL", .5);
      bbFx("bb_xslash", { x: c.x - wid(t) * .25, y: c.y + hgt(t) * .42 }, t, 1.25); slashSheet(c, -.7, { L: hgt(t) * 1.15, w: 34 * t.s, rgb: BB_STEEL, ms: 420 }); slashSheet(c, .7, { L: hgt(t) * 1.15, w: 34 * t.s, rgb: BB_STEEL, ms: 420 }); markGate(); bbLand(t, C.r, w, tv(C, "dmg"), { tier: "strong" });
      if (C.r.hit) { flash("#fff", .45, 25, 200).catch(() => {}); impactRays(c, nP(C, 20), 20, 300 * t.s, 340, "220,236,255"); sparks(c, nP(C, 24), BB_STEEL, 1.2); npcBar(t, 240, 240 - tv(C, "dmg"), 240); shake(tv(C, "shk"), 380).catch(() => {}); }
      await hitstop(tv(C, "stop")); await wait(520); } },
    { name: "Back", run: async () => { fdim(0, 380).catch(() => {}); FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 420, EASE.sine).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

def("barrage", { status: "approved", who: "zarg", boss: "ss", foes: 2, name: "Barrage", icon: "i_barrage", tag: "Wind-up · replaces the attack · one more target",
  intro: "Several shots are readied at once, then one volley strikes every target. It replaces the glow that plays before the attack today.",
  tune: [TW_R(), TO("res", "Result", RES_MULTI, 0), T("ready", "Shots readied", 5, 2, 9, 1), T("readyMs", "Ready time (ms)", 620, 250, 1400, 10), T("per", "Shots per target", 3, 1, 6, 1), T("gap", "Time between shots (ms)", 70, 30, 200, 5), T("dmg", "Damage, example", 16, 5, 80, 1), TP()],
  beats: [
    { name: "Ready the volley", run: async (C) => { C.L = foeList(); C.R = bbResults(C, C.L, true); await bbBarrageWindup(C, tv(C, "ready"), tv(C, "readyMs")); } },
    { name: "The volley", gate: true, note: "every target, one number each", run: async (C) => { const a = WA(), w = bbRanged(C), L = C.L, per = tv(C, "per"), jobs = []; let gate = false;
      for (let n = 0; n < per; n++) for (let i = 0; i < L.length; i++) { const t = L[i], c = center(t), r = C.R[i], q = r.hit ? { x: c.x + rnd(-14, 14) * t.s, y: c.y + rnd(-26, 18) * t.s } : { x: c.x - 80, y: c.y - 70 + n * 20 };
        jobs.push((async () => { await bbShot(a, w, q, (n - (per - 1) / 2) * 10); if (!gate) { gate = true; markGate(); } if (r.hit) { sparks(q, nP(C, 5), BB_GOLD, .7); hitReact(t, "normal"); } if (n === per - 1) { bbLand(t, r, w, tv(C, "dmg")); if (r.hit && !i) npcBar(t, 240, 240 - tv(C, "dmg"), 240); } })());
        slide(a, -face(a) * 8, 40, a.dy).then(() => slide(a, 0, 80, 0)).catch(() => {}); await wait(tv(C, "gap")); }
      await Promise.all(jobs); shake(4, 160).catch(() => {}); await wait(620); } },
  ] });

def("warning", { status: "approved", who: "zarg", boss: "ss", foes: 2, name: "Warning Shot", icon: "i_warning", tag: "Strike · replaces the attack · no damage",
  intro: "One shot per target, placed to graze. No second shot after the normal one any more.",
  rules: "Missed targets show MISS and get nothing. If everything is missed the normal attack plays.",
  tune: [TO("take", "The choice", ["Shaken", "Slow", "Lose Mind Points"], 0), TW_R(), TO("res", "Result", RES_MULTI, 0), T("aim", "Aim time (ms)", 420, 150, 1000, 10), T("gap", "Time between shots (ms)", 150, 50, 400, 10), T("mp", "MP lost, example (SL × 10)", 40, 10, 40, 10), TP()],
  beats: [
    { name: "Aim", run: async (C) => { const a = WA(); C.L = foeList(); C.R = bbResults(C, C.L, true); C.none = !bbAnyHit(C.R); if (C.none) { await bbPlainMiss(a, C.L, bbRanged(C), true); return; } sfx("cursor", .35); lean(a, -5 * a.baseFlip, 220).catch(() => {}); for (const t of C.L) reticle(center(t), { r0: 80 * t.s, r1: 26 * t.s, ms: tv(C, "aim"), hold: 80 }); await wait(tv(C, "aim")); } },
    { name: "The shot", gate: true, run: async (C) => { if (C.none) return; C.hit = await bbWarnShots(C, WA(), C.L, C.R, bbRanged(C), 1); } },
    { name: "The warning lands", run: async (C) => { if (C.none) return; bbWarnEffect(C, C.hit, bbTake("warning", ["shaken", "slow", "mp"], C), tv(C, "mp")); lean(WA(), 0, 240).catch(() => {}); await wait(950); } },
  ] });

def("crossfire", { status: "approved", changes: [{ id: "v3-shot", re: "The monster projectile needs to be more generic: a subtle magic energy particle", text: "The arrow is now a small soft energy particle. Its broken pieces became motes, and the bow and clatter sounds are gone (the enemy's shot is a quiet Magic1)." }], who: "zarg", boss: "ss", foes: 1, name: "Crossfire", icon: "i_crossfire", tag: "Interrupt · replaces the enemy's shot",
  intro: "The enemy fires. One breath, one shot, and the two meet halfway. The enemy's shot scatters into motes and everyone it targeted shows MISS.",
  rules: "It takes over the enemy's attack animation, so the shot is stopped in the air, never after it already missed.",
  tune: [TW_R(), T("draw", "The enemy's wind-up (ms)", 360, 120, 900, 10), T("slow", "Slow-motion flight (ms)", 620, 250, 1400, 10), T("meet", "Where they meet (% of the way from the shooter)", 48, 20, 80, 1), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("spk", "Sparks", 26, 0, 80, 2), T("shk", "Shake (px)", 5, 0, 20, 1), TP()],
  beats: [
    { name: "The enemy shoots", run: async (C) => { const o = ORC; await wait(150); await lean(o, -8 * o.baseFlip, tv(C, "draw")); sfx("magic1", .4); await lean(o, 4 * o.baseFlip, 70); lean(o, 0, 160).catch(() => {}); } },
    { name: "The world slows", note: "the shot hangs in the air", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 240, "#080a14").catch(() => {}); sfx("stare", .4); lean(a, -5 * a.baseFlip, 220).catch(() => {}); edgeGlint(a, { ms: 360, rgb: BB_GOLD });
      C.v = moveTarget(1) && moveTarget(1) !== ORC ? moveTarget(1) : a; const s = center(ORC), v = center(C.v), k = tv(C, "meet") / 100; C.s = { x: s.x + face(ORC) * wid(ORC) * .3, y: s.y }; C.m = { x: lerp(C.s.x, v.x, k), y: lerp(C.s.y, v.y, k) };
      C.fl = fly(C.s, C.m, { ms: tv(C, "slow"), ease: EASE.lin, draw: energyMote(ORC.s) }); await wait(Math.max(0, tv(C, "slow") - (bbRanged(C).bow ? 270 : 100))); } },
    { name: "One shot", run: async (C) => { slide(WA(), -face(WA()) * 10, 80, 0).then(() => slide(WA(), 0, 220, 0)).catch(() => {}); await bbShot(WA(), bbRanged(C), C.m); } },
    { name: "They meet", gate: true, run: async (C) => { await C.fl; const m = C.m; markGate(); sfx("parry", .6); bbFx("bb_parry", { x: m.x, y: m.y + 46 }, ORC, .7); flash("#fff3d0", .35, 25, 170).catch(() => {}); sparks(m, Math.round(tv(C, "spk") * dens(C)), BB_GOLD, 1.2); impactRays(m, nP(C, 10), 8, 120, 260, "255,240,200"); shake(tv(C, "shk"), 200).catch(() => {}); gameNum(C.v, 0, { kind: "miss" });
      for (let k = 0; k < nP(C, 16); k++) { const an = rnd(0, Math.PI * 2), v = rnd(.05, .22); addP("hit", { x: m.x, y: m.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, drag: .97, life: rnd(500, 950), r: rnd(3, 6), draw: (c, p, u) => glow(c, p.x, p.y, p.r * 2.6 * (1 - u * .5), ENERGY, .8 * (1 - u)) }); }
      await wait(640); fdim(0, 300).catch(() => {}); lean(WA(), 0, 260).catch(() => {}); await wait(420); } },
  ] });

// ── two moves on one attack
def("combo_bw", { status: "approved", who: "zarg", boss: "combo", foes: 2, name: "Barrage + Warning Shot", icon: "i_barrage", tag: "Two slots: wind-up, then strike",
  intro: "Both moves on one attack. Barrage readies the volley, Warning Shot owns the shots. One volley, no damage, the warning lands on everyone hit.",
  tune: [TO("take", "Warning Shot's choice", ["Shaken", "Slow", "Lose Mind Points"], 0), TW_R(), TO("res", "Result", RES_MULTI, 0), T("ready", "Shots readied", 5, 2, 9, 1), T("readyMs", "Ready time (ms)", 620, 250, 1400, 10), T("per", "Shots per target", 2, 1, 5, 1), T("gap", "Time between shots (ms)", 80, 30, 250, 5), T("mp", "MP lost, example (SL × 10)", 40, 10, 40, 10), TP()],
  beats: [
    { name: "Wind-up · Barrage", run: async (C) => { C.L = foeList(); C.R = bbResults(C, C.L, true); C.none = !bbAnyHit(C.R); await bbBarrageWindup(C, tv(C, "ready"), tv(C, "readyMs")); } },
    { name: "Strike · Warning Shot", gate: true, run: async (C) => { C.hit = await bbWarnShots(C, WA(), C.L, C.R, bbRanged(C), tv(C, "per")); } },
    { name: "The warning lands", run: async (C) => { if (C.hit.length) bbWarnEffect(C, C.hit, bbTake("warning", ["shaken", "slow", "mp"], C), tv(C, "mp")); await wait(950); } },
  ] });
def("combo_bb", { status: "approved", changes: [{ id: "v3-stare", re: "Stare sfx plays two times, reduce it to one", text: "Stare plays once, on Breach's aim. Rule for every combined attack: the losing move does not repeat a sound the attack already played." }], who: "blanche", boss: "combo", foes: 1, name: "Breach + Bone Crusher", icon: "i_breach", tag: "Same slot: one strikes, the other only lands",
  intro: "Both want the strike. Breach is first on the list, so it plays in full; Bone Crusher shows only its effect right after the break, with no second swing.",
  rules: "The card should not offer this pair (Breach already makes the attack deal no damage). It is here so you can judge how a losing move looks.",
  tune: [TO("take", "Breach's choice", ["Destroy the shield", "Destroy the armour", "Expose"], 0), TO("take2", "Bone Crusher's choice", ["Dazed", "Weak", "Lose Mind Points"], 0), TW_M(), TO("res", "Result", RES_ONE, 0), T("gap", "Pause before the second effect (ms)", 420, 0, 1000, 10), T("hold", "Aim hold (ms)", 320, 80, 800, 10), T("stop", "Freeze on the crack (ms)", 200, 0, 500, 10), T("zoom", "Camera push (%)", 112, 100, 140, 1), T("shk", "Shake (px)", 7, 0, 24, 1), T("mp", "MP lost, example", 40, 10, 40, 10), TP()],
  beats: [
    { name: "One run-up", run: async (C) => { C.L = [ORC]; C.R = bbResults(C, C.L); C.none = !bbAnyHit(C.R); if (C.none) { await bbPlainMiss(WA(), C.L, bbMelee(C)); return; } await bbRunTo(WA(), C.L, 420); } },
    { name: "Strike · Breach", gate: true, run: async (C) => { if (C.none) return; await bbBreachStrike(C, WA(), ORC, C.R[0], bbMelee(C), tv(C, "take")); await wait(tv(C, "gap")); } },
    { name: "Impact only · Bone Crusher", note: "no swing", run: async (C) => { if (C.none) return; bbBoneEffect(C, [ORC], tv(C, "take2"), tv(C, "mp"), ["stare"]); await wait(760); } },
    { name: "Back", run: async (C) => { if (C.none) return; FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 420, EASE.sine).catch(() => {}); lean(WA(), 0, 120).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

// ── Counterattack: the wind-up of the free attack it grants; the weapon's own attack follows with no pause
def("counter", { who: "blanche", boss: "wm", foes: 1, name: "Counterattack", icon: "i_counter", tag: "Wind-up · replaces the free attack's animation",
  changes: [{ id: "v7-parry", re: "Try muting parry too", text: "Muted. Every Counterattack sound now has its own On / Off switch, so you can try any mix and send it." }, { id: "v6-guard", re: "Try muting SE_GUARDC", text: "Muted. The Guard sound switch turns it back on if you want to compare." }, { id: "v5-step", re: "Remove the half step and go straight to running up to counterattack", text: "The half step is gone. After the glint Blanche runs straight up, strikes and runs back, as one animation. DashA plays once, on the run-up." }],
  intro: "The fighter turns the blow aside (they were hit) or slips past it (it missed), a glint runs up the blade, and they go straight in. One run-up, the weapon's own hit.",
  rules: "Only the enemy's swing at the start is a stand-in. The game already resolved it.",
  tune: [TO("take", "The enemy's attack", ["Hit: turned aside", "Missed: sidestep"], 0), TW_M(), TO("res", "The counter's result", RES_ONE, 0), TO("gsnd", "Guard sound (SE_GUARDC)", ["Off", "On"], 0), TO("psnd", "Clash sound (Parry)", ["Off", "On"], 0), TO("esnd", "Sidestep sound (Evasion1)", ["Off", "On"], 1), TO("ssnd", "Glint sound (Shing)", ["Off", "On"], 1), TO("dsnd", "Run-up sound (DashA)", ["Off", "On"], 1), T("stop", "Freeze on the clash (ms)", 140, 0, 400, 10), T("glint", "Glint time (ms)", 420, 150, 900, 10), T("slip", "Step distance (px)", 46, 10, 120, 2), T("run", "Run-up time (ms)", 340, 200, 700, 10), T("dmg", "Damage, example", 14, 5, 80, 1), TP()],
  beats: [
    { name: "Read the blow", note: "guard comes up", run: async (C) => { C.r = bbResults(C, [ORC])[0]; if (tv(C, "gsnd") === 1) sfx("guard", .4); await lean(WA(), -7 * WA().baseFlip, 150); } },
    { name: "Turn it aside / slip past", note: "clash in gold sparks, or a sidestep with afterimages", run: async (C) => { const a = WA(), miss = BB_PLAN ? !!BB_PLAN.enemyMissed : tv(C, "take") === 1, d = tv(C, "slip") * a.s;
      if (miss) { if (tv(C, "esnd")) sfx("evade", .5); dustBurst(feet(a), { n: 8, s: a.s * .7 }); afterimage(a, { opacity: .5, ms: 320 }); const mv = slide(a, -face(a) * d * .5, 170, d * .55); await wait(60); afterimage(a, { opacity: .4, ms: 300 }); await mv; await wait(140); }
      else { const p = { x: OX(a) + face(a) * wid(a) * .42, y: OY(a) - hgt(a) * .12 }; if (tv(C, "psnd")) sfx("parry", .6); bbFx("bb_parry", p, a, .8); flash("#fff3d0", .28, 30, 160).catch(() => {}); sparks({ x: p.x, y: p.y - hgt(a) * .42 }, nP(C, 18), BB_GOLD, 1.1); shake(5, 180).catch(() => {}); await slide(a, -face(a) * d * .5, 110, 0); await hitstop(tv(C, "stop")); } } },
    { name: "Steel glint", note: "the answer is coming", run: async (C) => { const a = WA(); if (tv(C, "ssnd")) sfx("shing", .5); lean(a, 9 * a.baseFlip, 220).catch(() => {}); edgeGlint(a, { ms: tv(C, "glint") }); await wait(tv(C, "glint") * .7); flashActor(a, "#dff0ff", 260).catch(() => {}); await wait(tv(C, "glint") * .3); } },
    { name: "Straight in, strike", gate: true, note: "one run-up, the weapon's own hit", run: async (C) => { const a = WA(), w = bbMelee(C), t = ORC; lean(a, 0, 120).catch(() => {}); { if (tv(C, "dsnd")) sfx("dash", .45); const f = front(t, 92); dustBurst(feet(a), { n: 8, s: a.s * .8 }); await trailMove(a, f.x, f.y, tv(C, "run")); } await lean(a, -10 * a.baseFlip, 80); sfx(w.swing, .35); await lean(a, 16 * a.baseFlip, 80); markGate();
      if (w.cut) slashSheet(center(t), w.thrust ? 0 : -.5, { L: hgt(t) * .85, w: 22 * t.s, rgb: BB_STEEL, ms: 280 }); bbLand(t, C.r, w, tv(C, "dmg")); if (C.r.hit) { npcBar(t, 240, 240 - tv(C, "dmg"), 240); shake(w.heavy ? 6 : 4, 140).catch(() => {}); } await wait(420); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async () => { await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });
