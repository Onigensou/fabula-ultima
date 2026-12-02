// ═════════ Core book skills, wave 2 (Heartbreaker, Fleeting Moment, Disarming Rhetoric, Withstand) — HOST-NEUTRAL (move-engine)
// Loads after core-martial head.js + takeover.js: it reuses their weapon looks (bbMelee, bbLand, bbResults, bbPlainMiss), the
// plan (BB_PLAN) and Counterattack's opening. No floating text: numbers and status words are the game's own display.
Object.assign(GROUPS, { db: "Darkblade · Heroic", wm2: "Weaponmaster · Heroic", or: "Orator · Heroic", fu: "Fury" });
const HB_RED = "232,40,72", HB_PINK = "255,120,160", HB_DARK = "70,10,30", FM_ICE = "210,232,255", DR_GOLD = "255,226,150", WS_AMBER = "255,170,70", WS_GREEN = "120,240,150";

// a heart outline (filled), centred on 0,0, size s
function heartPath(c, x, y, s) { c.beginPath(); c.moveTo(x, y + s * .35); c.bezierCurveTo(x - s * 1.05, y - s * .35, x - s * .55, y - s * 1.05, x, y - s * .45); c.bezierCurveTo(x + s * .55, y - s * 1.05, x + s * 1.05, y - s * .35, x, y + s * .35); c.closePath(); }
const chest = (a) => ({ x: OX(a) + face(a) * wid(a) * .06, y: OY(a) - (a.lift || 0) - hgt(a) * .58 });
// the bond: a thin pulsing thread between two bodies; returns a stop()
function bondThread(a, t, { rgb = HB_PINK, ms = 1600 } = {}) { let on = true;
  addP("hit", { x: 0, y: 0, life: ms, draw: (c, _, u) => { const p = chest(a), q = center(t), k = on ? Math.min(1, u * 6) : 0, n = 22;
    c.strokeStyle = `rgba(${rgb},${.75 * k * (u > .85 ? (1 - u) / .15 : 1)})`; c.lineWidth = 2.5; c.beginPath();
    for (let i = 0; i <= n; i++) { const f = i / n, x = lerp(p.x, q.x, f), y = lerp(p.y, q.y, f) + Math.sin(f * Math.PI * 3 + u * 18) * 6 * Math.sin(f * Math.PI); c[i ? "lineTo" : "moveTo"](x, y); } c.stroke();
    const f = (u * 2.2) % 1; glow(c, lerp(p.x, q.x, f), lerp(p.y, q.y, f), 12, rgb, .8 * k); } });
  return () => { on = false; }; }
// small hearts thrown out of a point
function heartShards(pt, n, rgb = HB_PINK, k = 1) { for (let i = 0; i < n; i++) { const an = rnd(0, Math.PI * 2), sp = rnd(.18, .42) * k;
  addP("hit", { x: pt.x, y: pt.y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - .08, g: .0006, drag: .985, life: rnd(600, 1000), s: rnd(5, 10) * k, rot: rnd(-1, 1),
    draw: (c, p, u) => { c.save(); c.translate(p.x, p.y); c.rotate(p.rot + u * 2); c.fillStyle = `rgba(${rgb},${1 - u})`; heartPath(c, 0, 0, p.s); c.fill(); c.restore(); } }); } }

// ═════════ Heartbreaker (Darkblade Heroic): a strike. Half the fighter's HP becomes 10 × Bond extra damage, one creature only.
def("heartbreaker", { status: "new", who: "keren", boss: "db", foes: 1, name: "Heartbreaker", icon: "i_heartbreaker", tag: "Strike · replaces the attack · half your HP",
  intro: "The fighter tears their own heart open along the bond to the target, runs the red thread in one breath and breaks it on the blade. One run-up, one heavy crimson strike.",
  rules: "A strike like Bone Crusher: it replaces the attack's animation and keeps the weapon's own hit. Only on a hit (Miss shows the normal attack). The HP cost number is the game's own; it is shown here as a stand-in.",
  tune: [TW_M(), TO("res", "Result", RES_ONE, 0), T("bond", "Bond strength", 2, 1, 3, 1), T("beats", "Heartbeats", 2, 1, 3, 1), T("beat", "Time between heartbeats (ms)", 420, 250, 700, 10), T("dim", "Scene dim (%)", 50, 0, 80, 5), T("run", "Run-up time (ms)", 320, 200, 600, 10), T("stop", "Freeze on the hit (ms)", 160, 0, 400, 10), T("shk", "Shake (px)", 12, 0, 26, 1), T("dmg", "Weapon damage, example", 16, 5, 60, 1), TP()],
  beats: [
    { name: "The heart offered", note: "a heartbeat, the heart cracks, the bond lights up", run: async (C) => { const a = WA(), t = ORC; C.r = bbResults(C, [t])[0]; if (!C.r.hit) return;
      fdim(tv(C, "dim") / 100, 320, "#14030a").catch(() => {}); const h = chest(a), n = tv(C, "beats"), gap = tv(C, "beat");
      addP("hit", { x: h.x, y: h.y, life: n * gap + 260, draw: (c, p, u) => { const tt = u * (n * gap + 260), ph = (tt % gap) / gap, pulse = tt < n * gap ? 1 + .35 * Math.exp(-ph * 9) : 1.4, s = 22 * a.s * pulse, k = tt > n * gap ? 1 - (tt - n * gap) / 260 : Math.min(1, u * 8);
        glow(c, p.x, p.y, s * 2.2, HB_RED, .55 * k); c.fillStyle = `rgba(${HB_RED},${.95 * k})`; heartPath(c, p.x, p.y + s * .2, s); c.fill(); c.strokeStyle = `rgba(255,210,220,${.8 * k})`; c.lineWidth = 2; c.stroke(); } });
      for (let i = 0; i < n; i++) { sfx("darkness1", .32); shake(2, 90).catch(() => {}); squash(a, 1.03, .97, 70).then(() => squash(a, 1, 1, 140)).catch(() => {}); await wait(gap); }
      sfx("crack", .45); sfx("darkness3", .4); const hb = bbFx("dark_burst", { x: h.x, y: h.y + hgt(a) * .2 }, a, .55); (async () => { await wait(520); if (hb && hb.stop) hb.stop(160); })().catch(() => {}); heartShards(h, nP(C, 10), HB_RED, a.s); flashActor(a, "#ff5a78", 300).catch(() => {});
      if (!BB_PLAN) gameNum(a, Math.floor(180 / 2), { kind: "spend" });   // the game shows its own HP cost
      C.thread = bondThread(a, t, { ms: 1400 }); edgeGlint(a, { ms: 360, rgb: HB_RED }); await wait(420); } },
    { name: "Along the thread", note: "one run-up", run: async (C) => { const a = WA(), t = ORC, w = bbMelee(C); if (!C.r.hit) { await bbPlainMiss(a, [t], w, false); return; }
      sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const f = front(t, 92); await trailMove(a, f.x, f.y, tv(C, "run")); } },
    { name: "Heartbreak", gate: true, note: "the weapon's own hit, a crimson crescent, the bond snaps", run: async (C) => { if (!C.r.hit) return; const a = WA(), t = ORC, w = bbMelee(C), c = center(t);
      await lean(a, -14 * a.baseFlip, 90); sfx(w.swing, .35); sfx("slashL", .45); await lean(a, 20 * a.baseFlip, 80);
      bbFx("dark_crescent", { x: c.x, y: c.y + hgt(t) * .3 }, t, 1.1); slashSheet(c, -.55, { L: hgt(t) * 1.05, w: 30 * t.s, rgb: HB_RED, ms: 360 }); markGate();
      bbLand(t, C.r, w, tv(C, "dmg") + 10 * tv(C, "bond"), { tier: "strong" }); if (C.thread) C.thread();
      sfx("darkness5", .4); flash("#ff2d55", .32, 25, 200).catch(() => {}); heartShards(c, nP(C, 16), HB_PINK, t.s * 1.2); impactRays(c, nP(C, 14), 14, 220 * t.s, 320, HB_RED);
      bbFx("dark_burst", { x: c.x, y: c.y + hgt(t) * .3 }, t, .8); npcBar(t, 240, 240 - tv(C, "dmg") - 10 * tv(C, "bond"), 240); shake(tv(C, "shk"), 340).catch(() => {}); await hitstop(tv(C, "stop")); await wait(480); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async (C) => { fdim(0, 360).catch(() => {}); if (C.r && C.r.hit) await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

// ═════════ Fleeting Moment (Weaponmaster Heroic): a Counterattack with a sword adds the High Roll. The opening is Counterattack's;
// the strike becomes one stopped instant: everything freezes, the fighter is already past, the cut appears, then time resumes.
const FM_OPEN = SK.counter.beats.slice(0, 3);   // read the blow, turn it aside / slip past, steel glint (core-martial takeover.js)
def("fleeting", { status: "new", who: "blanche", boss: "wm2", foes: 1, name: "Fleeting Moment", icon: "i_fleeting", tag: "Counterattack with a sword · + High Roll",
  intro: "Counterattack's opening, then the moment stops: the colour drains, a hairline of light crosses the field, and the fighter is already behind the enemy. Time starts again and the cut opens.",
  rules: "Plays in place of Counterattack's strike when the counter is made with a sword and the fighter has Fleeting Moment. The number is the counter's damage plus the High Roll.",
  tune: [TO("take", "The enemy's attack", ["Hit: turned aside", "Missed: sidestep"], 0), TO("res", "The counter's result", RES_ONE, 0), TO("gsnd", "Guard sound (SE_GUARDC)", ["Off", "On"], 0), TO("psnd", "Clash sound (Parry)", ["Off", "On"], 0), TO("esnd", "Sidestep sound (Evasion1)", ["Off", "On"], 1), TO("ssnd", "Glint sound (Shing)", ["Off", "On"], 1), TO("dsnd", "Run-up sound (DashA)", ["Off", "On"], 1),
    T("stop", "Freeze on the clash (ms)", 140, 0, 400, 10), T("glint", "Glint time (ms)", 420, 150, 900, 10), T("slip", "Step distance (px)", 46, 10, 120, 2),
    T("still", "The stopped moment (ms)", 520, 200, 1200, 10), T("dim", "Colour drain (%)", 55, 0, 85, 5), T("past", "How far behind the enemy (px)", 90, 40, 180, 5), T("shk", "Shake (px)", 10, 0, 26, 1), T("dmg", "Counter damage, example", 14, 5, 60, 1), T("hr", "High Roll, example", 8, 1, 12, 1), TP()],
  beats: [...FM_OPEN.map((b) => ({ ...b })),
    { name: "The moment stops", note: "one step and the fighter is past", run: async (C) => { const a = WA(), t = ORC, c = center(t); C.w = BB_MELEE[0];
      if (tv(C, "dsnd")) sfx("dash", .45); sfx("wind4", .35); fdim(tv(C, "dim") / 100, 120, "#0a1020").catch(() => {});
      addP("hit", { x: 0, y: c.y, life: tv(C, "still") + 520, draw: (cx, p, u) => { const L = tv(C, "still") + 520, tt = u * L, k = Math.min(1, tt / 90), out = tt > tv(C, "still") + 200 ? 1 - (tt - tv(C, "still") - 200) / 320 : 1;
        cx.strokeStyle = `rgba(${FM_ICE},${.85 * k * out})`; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(0, p.y); cx.lineTo(W * k, p.y); cx.stroke(); glow(cx, W * k, p.y, 18, FM_ICE, .9 * out); } });
      afterimage(a, { opacity: .55, ms: 420 }); const bx = OX(t) - face(t) * tv(C, "past") * t.s; await trailMove(a, bx, OY(t) + 6, 90);
      a.flip = -a.flip; setPos(a, a.dx, a.dy); slashSheet(c, -.08, { L: hgt(t) * 1.3, w: 10 * t.s, rgb: FM_ICE, ms: tv(C, "still") + 200 }); await wait(tv(C, "still")); } },
    { name: "Time resumes", gate: true, note: "the cut opens · counter damage + High Roll", run: async (C) => { const a = WA(), t = ORC, c = center(t), r = bbResults(C, [t])[0];
      sfx("key", .5); await wait(110); fdim(0, 160).catch(() => {}); markGate(); sfx("slashL", .55);
      if (r.hit) { slashSheet(c, -.08, { L: hgt(t) * 1.4, w: 30 * t.s, rgb: "255,255,255", ms: 300 }); bbLand(t, r, C.w, tv(C, "dmg") + tv(C, "hr"), { tier: "strong" }); flash("#e8f4ff", .4, 20, 180).catch(() => {});
        sparks(c, nP(C, 20), FM_ICE, 1.1); impactRays(c, nP(C, 12), 12, 240 * t.s, 300, FM_ICE); npcBar(t, 240, 240 - tv(C, "dmg") - tv(C, "hr"), 240); shake(tv(C, "shk"), 320).catch(() => {}); }
      else bbLand(t, r, C.w, 0); await wait(560); } },
    { name: "Back", run: async () => { const a = WA(); a.flip = a.baseFlip; setPos(a, a.dx, a.dy); await backHome(a, { quiet: true }); await wait(300); } },
  ] });

// ═════════ Disarming Rhetoric (Orator Heroic): a Skill on one soldier who is Shaken or in Crisis. Words (no text) reach them, the
// hostility drains out, they lower their guard and walk off the field. The game takes them out of the battle afterwards.
def("disarm", { status: "new", who: "hina", boss: "or", foes: 1, name: "Disarming Rhetoric", icon: "i_disarm", tag: "Skill · a Shaken soldier leaves the battle",
  intro: "The speaker steps forward and talks. Soft rings of gold travel across the field; the red edge around the enemy fades with each one, the weapon drops, and they turn and walk away.",
  rules: "The walk-off ends with the creature gone from view; the game then removes it from the battle (no defeat, no rewards).",
  tune: [T("rings", "Rings of words", 3, 1, 5, 1), T("gap", "Time between rings (ms)", 380, 200, 700, 10), T("calm", "Calm-down time (ms)", 700, 300, 1400, 20), T("walk", "Walk-off time (ms)", 1500, 700, 2600, 50), T("dist", "Walk-off distance (px)", 420, 200, 700, 10), T("dim", "Scene dim (%)", 25, 0, 60, 5), TP()],
  beats: [
    { name: "A word", note: "a step forward, a hand raised", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 300, "#0c0a06").catch(() => {}); sfx("bell1", .3); await slide(a, face(a) * 26 * a.s, 260, 0); await lean(a, 6 * a.baseFlip, 180);
      C.aura = true; const t = ORC; addP("hit", { x: 0, y: 0, life: 9000, draw: (c, _, u) => { if (!C.aura) return; const q = center(t), k = C.auraK == null ? 1 : C.auraK; for (let i = 0; i < 2; i++) glow(c, q.x + rnd(-6, 6), q.y + rnd(-8, 8), hgt(t) * .42, "220,50,40", .16 * k); } });
      for (let i = 0; i < nP(C, 8); i++) ember("hit", center(t).x + rnd(-.3, .3) * wid(t), center(t).y + rnd(-.3, .3) * hgt(t), "230,70,50", { life: rnd(500, 900) }); bbShiver(t, 360).catch(() => {}); } },
    { name: "The words land", note: "rings of gold, the red edge fades", run: async (C) => { const a = WA(), t = ORC, n = tv(C, "rings"); C.auraK = 1;
      for (let i = 0; i < n; i++) { sfx(i === n - 1 ? "saint2" : "saint1", .28); const p = { x: OX(a) + face(a) * wid(a) * .35, y: OY(a) - hgt(a) * .62 }, q = center(t);
        fly(p, q, { ms: 520, ease: EASE.sine, draw: (c, pp) => { c.strokeStyle = `rgba(${DR_GOLD},.85)`; c.lineWidth = 3; for (let k = 0; k < 3; k++) { c.beginPath(); c.arc(-k * 9, 0, 16 + k * 7, -.9, .9); c.stroke(); } glow(c, 0, 0, 14, DR_GOLD, .5); } })
          .then(() => { C.auraK = Math.max(0, 1 - (i + 1) / n); twinkles(q, { n: nP(C, 4), r: 40 * t.s, rgb: DR_GOLD }); }).catch(() => {});
        await wait(tv(C, "gap")); } await wait(520); lean(a, 0, 200).catch(() => {}); } },
    { name: "They lower their guard", gate: true, note: "a gold bloom, the weapon drops", run: async (C) => { const t = ORC; C.aura = false; markGate(); sfx("up2", .35);
      bbFx("sym_bloom_gold", feet(t), t, .9); flashActor(t, "#fff3cf", 420).catch(() => {}); for (let i = 0; i < nP(C, 12); i++) ember("hit", center(t).x + rnd(-.3, .3) * wid(t), center(t).y + rnd(-.3, .3) * hgt(t), "255,240,210", { life: rnd(800, 1300) });
      await lean(t, -8 * t.baseFlip, 260); await squash(t, 1.02, .95, 240); await wait(tv(C, "calm") * .6); await lean(t, 0, 220); await squash(t, 1, 1, 160); await wait(tv(C, "calm") * .4); } },
    { name: "They walk away", note: "turn round, walk off the field", run: async (C) => { const t = ORC, a = WA(); t.flip = -t.flip; setPos(t, t.dx, t.dy); await wait(240); sfx("dash", .25);
      const ms = tv(C, "walk"), x = OX(t) - tv(C, "dist") * t.s; /* enemies face the party (right): away = left */ moveActor(t, x, OY(t) - 10, ms, EASE.lin, { hop: 3 }).catch(() => {}); await wait(ms * .45); await fadeActor(t, 0, ms * .55);
      slide(a, 0, 260, 0).catch(() => {}); fdim(0, 400).catch(() => {}); await wait(300); } },
  ] });

// ═════════ Withstand (Fury): after Guard without covering anyone. HP = SL × the strongest Bond, and Might or Willpower one die size up.
def("withstand", { status: "new", who: "blanche", boss: "fu", foes: 1, name: "Withstand", icon: "i_withstand", tag: "After Guard without cover · heal, a die size up",
  intro: "Behind the guard the fighter plants their feet. An amber fury rises from the ground, warm pink motes of the bonds they carry gather in, the wounds close, and the chosen Attribute surges.",
  rules: "Plays after the Guard (the guard pose at the start is a stand-in). The heal number and the Attribute's die are the game's own display.",
  tune: [TO("attr", "Attribute raised", ["Might", "Willpower"], 0), T("sl", "Skill Level", 3, 1, 5, 1), T("bond", "Strongest Bond", 2, 1, 3, 1), T("brace", "Brace time (ms)", 520, 250, 1000, 10), T("motes", "Bond motes", 10, 0, 24, 1), T("shk", "Shake (px)", 4, 0, 14, 1), TP()],
  beats: [
    { name: "Brace", note: "feet planted, an amber flare", run: async (C) => { const a = WA(); sfx("fire2", .3); sfx("earth1", .2); bbFx("pool_amber", feet(a), a, 1.1); ring(feet(a), { rgb: WS_AMBER, r0: 20, r1: 140, ms: 520, w: 5, s: a.s });
      squash(a, 1.06, .93, 160).then(() => squash(a, 1, 1, 240)).catch(() => {}); shake(tv(C, "shk"), 200).catch(() => {}); dustBurst(feet(a), { n: nP(C, 10), s: a.s });
      for (let i = 0; i < nP(C, 14); i++) ember("hit", OX(a) + rnd(-.4, .4) * wid(a), OY(a) - rnd(0, .3) * hgt(a), WS_AMBER, { life: rnd(600, 1100) }); await wait(tv(C, "brace")); } },
    { name: "The bonds hold", gate: true, note: "pink motes gather, the heal lands", run: async (C) => { const a = WA(), c = center(a), n = nP(C, tv(C, "motes"));
      sfx("heal2", .35); for (let i = 0; i < n; i++) { const an = rnd(0, Math.PI * 2), r = rnd(120, 220) * a.s, from = { x: c.x + Math.cos(an) * r, y: c.y + Math.sin(an) * r * .6 - 40 };
        fly(from, { x: c.x + rnd(-10, 10), y: c.y + rnd(-14, 14) }, { ms: rnd(380, 560), ease: EASE.in, draw: (cx) => { glow(cx, 0, 0, 12, HB_PINK, .7); cx.fillStyle = `rgba(${HB_PINK},.9)`; heartPath(cx, 0, 0, 5); cx.fill(); } }).catch(() => {}); }
      await wait(480); markGate(); bbFx("spot_green", feet(a), a, 1); twinkles(c, { n: nP(C, 10), r: 60 * a.s, rgb: WS_GREEN }); flashActor(a, "#c8ffd8", 320).catch(() => {});
      gameNum(a, tv(C, "sl") * tv(C, "bond"), { kind: "gain" }); await wait(520); } },
    { name: "A die size up", note: "the Attribute surges", run: async (C) => { const a = WA(), rgb = tv(C, "attr") === 0 ? "255,120,80" : "120,170,255"; buffBeat(a); ring(feet(a), { rgb, r0: 30, r1: 120, ms: 600, w: 4, s: a.s });
      for (let i = 0; i < nP(C, 8); i++) addP("hit", { x: OX(a) + rnd(-.35, .35) * wid(a), y: OY(a) - rnd(.1, .5) * hgt(a), vy: rnd(-.22, -.12), life: rnd(600, 900), draw: (c, p, u) => { const k = 1 - u, s = 7 * a.s; c.fillStyle = `rgba(${rgb},${k})`; c.beginPath(); c.moveTo(p.x, p.y - s); c.lineTo(p.x + s, p.y); c.lineTo(p.x + s * .4, p.y); c.lineTo(p.x + s * .4, p.y + s); c.lineTo(p.x - s * .4, p.y + s); c.lineTo(p.x - s * .4, p.y); c.lineTo(p.x - s, p.y); c.closePath(); c.fill(); } });
      flashActor(a, tv(C, "attr") === 0 ? "#ffb39a" : "#b8d2ff", 300).catch(() => {}); await wait(900); } },
  ] });
