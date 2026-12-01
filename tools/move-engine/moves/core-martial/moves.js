// ═════════ Core book martial classes · the animations (round 1, 2026-12-02) — HOST-NEUTRAL (move-engine)
// Every number a reviewer may want is in `tune`. Reactions (Counterattack, Crossfire) play alone: the attack around them is
// the game's. No floating text: status words are the game's own number / status display.
def("counter", { who: "blanche", boss: "wm", name: "Counterattack", icon: "i_counter", tag: "Passive · reaction, then a free attack",
  intro: "The enemy's swing has finished. The fighter turns the blow aside (they were hit) or slips past it (it missed), a glint runs up the blade, and the answer is coming. The free attack then plays its own weapon animation.",
  rules: "Only the opening ships. The enemy's swing before it and the attack after it are stand-ins here.",
  tune: [TO("take", "The enemy's attack", ["Hit: turned aside", "Missed: sidestep"], 0), T("dim", "Scene dim (%)", 30, 0, 70, 5), T("stop", "Freeze on the clash (ms)", 140, 0, 400, 10), T("glint", "Glint time (ms)", 420, 150, 900, 10), T("slip", "Step distance (px)", 46, 10, 120, 2), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "Read the blow", note: "scene dims, guard comes up", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 220, "#0a0710").catch(() => {}); sfx("guard", .4); await lean(a, -7 * a.baseFlip, 150); } },
    { name: "Turn it aside / slip past", note: "clash in gold sparks, or a sidestep with afterimages", run: async (C) => { const a = WA(), v = moveVariant(), miss = v ? v === "miss" : tv(C, "take") === 1, d = tv(C, "slip") * a.s;
      if (miss) { sfx("evade", .5); dustBurst(feet(a), { n: 8, s: a.s * .7 }); afterimage(a, { opacity: .5, ms: 320 }); const m = slide(a, -face(a) * d * .5, 170, d * .55); await wait(60); afterimage(a, { opacity: .4, ms: 300 }); await m; await wait(140); }
      else { const p = { x: OX(a) + face(a) * wid(a) * .42, y: OY(a) - hgt(a) * .12 }; sfx("parry", .6); bbFx("bb_parry", p, a, .8); flash("#fff3d0", .28, 30, 160).catch(() => {}); sparks({ x: p.x, y: p.y - hgt(a) * .42 }, nP(C, 18), BB_GOLD, 1.1); shake(5, 180).catch(() => {});
        await slide(a, -face(a) * d * .5, 110, 0); await hitstop(tv(C, "stop")); } } },
    { name: "Steel glint", gate: true, note: "the answer is coming", run: async (C) => { const a = WA(); sfx("shing", .5); lean(a, 9 * a.baseFlip, 220).catch(() => {}); edgeGlint(a, { ms: tv(C, "glint") }); await wait(tv(C, "glint") * .7); flashActor(a, "#dff0ff", 260).catch(() => {}); markGate(); await wait(tv(C, "glint") * .3); } },
    { name: "Half step in", note: "then the free attack takes over", run: async (C) => { const a = WA(); sfx("wind7", .35); speedLines(true, { angle: face(a) > 0 ? 0 : Math.PI, alpha: .22, n: 14 }); dustBurst(feet(a), { n: 6, s: a.s * .7 }); await slide(a, face(a) * 34 * a.s, 170, 0); speedLines(false); fdim(0, 240).catch(() => {}); lean(a, 0, 180).catch(() => {}); await slide(a, 0, 200, 0); } },
  ] });

def("bladestorm", { who: "blanche", boss: "wm", name: "Bladestorm", icon: "i_bladestorm", tag: "10 MP · the attack strikes one more creature",
  intro: "The blade whirls once round the body, and the wind of it runs out along the floor to the extra creature. The attack then hits everyone it targets.",
  rules: "The flourish ships; the attack after it is a stand-in.",
  tune: [T("size", "Whirl size (%)", 115, 60, 200, 5), T("turns", "Whirls", 2, 1, 3, 1), T("gap", "Time between whirls (ms)", 300, 160, 600, 10), T("run", "Wind run to the extra creature (ms)", 360, 150, 800, 10), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "Gather", run: async () => { const a = WA(); sfx("wind7", .3); squash(a, 1.07, .92, 180).catch(() => {}); edgeGlint(a, { ms: 320 }); await wait(280); } },
    { name: "Whirl", note: "spin round the waist, dust on the floor", run: async (C) => { const a = WA(), n = tv(C, "turns"); squash(a, 1, 1, 120).catch(() => {});
      for (let i = 0; i < n; i++) { sfx(i % 2 ? "swingf" : "swingd", .5); bbFx("bb_spin", feet(a), a, .95 * tv(C, "size") / 100, { rate: 1.15 }); lean(a, (i % 2 ? -10 : 10) * a.baseFlip, 110).catch(() => {}); afterimage(a, { opacity: .35, ms: 240 });
        ring(feet(a), { rgb: BB_STEEL, r0: 20, r1: 150, ms: 480, w: 5, s: a.s }); dustBurst(feet(a), { n: Math.round(nP(C, 10)), s: a.s }); await wait(tv(C, "gap")); }
      lean(a, 0, 150).catch(() => {}); } },
    { name: "Wind to the extra creature", gate: true, note: "a crescent runs to the added target and marks it", run: async (C) => { const a = WA(), L = foeList(), t = L[L.length - 1], p = center(t); sfx("wind4", .45);
      await fly({ x: OX(a) + face(a) * wid(a) * .5, y: OY(a) - hgt(a) * .3 }, { x: p.x, y: p.y + hgt(t) * .12 }, { ms: tv(C, "run"), ease: EASE.quad, draw: windBlade(hgt(a) * .62, 22 * a.s, BB_STEEL) });
      markGate(); sfx("swingf", .3); ring(feet(t), { rgb: BB_STEEL, r0: 100, r1: 40, ms: 420, w: 5, s: t.s }); slashSheet(p, -.35, { L: hgt(t) * .5, w: 12 * t.s, rgb: BB_STEEL, ms: 260 }); await wait(260); } },
  ] });

def("bone", { who: "blanche", boss: "wm", name: "Bone Crusher", icon: "i_bone", tag: "Passive · no damage, Dazed / Weak / MP loss",
  intro: "The strike turns into a crushing blow: a heavy thud, the floor cracks, and no wound opens. What the blow broke depends on the choice.",
  rules: "It lands on every creature the attack hit. The status word and the MP number are the game's own.",
  tune: [TO("take", "The choice", ["Dazed", "Weak", "Lose Mind Points"], 0), T("hold", "Wind-up hold (ms)", 260, 80, 700, 10), T("stop", "Freeze on the blow (ms)", 120, 0, 400, 10), T("shk", "Shake (px)", 9, 0, 24, 1), T("mp", "MP lost, example (SL × 10)", 40, 10, 40, 10), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "Step in, weapon high", run: async (C) => { const a = WA(); await stepIn(a, ORC, 420, "move1"); sfx("swingd", .35); lean(a, -16 * a.baseFlip, 260).catch(() => {}); await liftTo(a, 16 * a.s, 260); edgeGlint(a, { ms: 260, rgb: BB_GOLD }); await wait(tv(C, "hold")); } },
    { name: "The blow", gate: true, note: "thud, floor crack, no wound", run: async (C) => { const a = WA(), L = foeList(); liftTo(a, 0, 70).catch(() => {}); await lean(a, 22 * a.baseFlip, 80); markGate(); sfx("blowL", .7); sfx("earth1", .3); flash("#fff", .3, 25, 130).catch(() => {}); shake(tv(C, "shk"), 320).catch(() => {});
      for (const t of L) { bbFx("bb_blunt", { x: center(t).x, y: center(t).y + hgt(t) * .2 }, t, .75); crack(feet(t), t.s); dustBurst(feet(t), { n: nP(C, 12), s: t.s }); hitReact(t, "strong"); squash(t, 1.1, .86, 70).then(() => squash(t, 1, 1, 260)).catch(() => {}); }
      await hitstop(tv(C, "stop")); } },
    { name: "What it broke", note: "Dazed: stars · Weak: strength drains down · MP: blue motes torn loose", run: async (C) => { const L = foeList(), take = moveVariant() ? ["dazed", "weak", "mp"].indexOf(moveVariant()) : tv(C, "take");
      for (const t of L) { const h = head(t);
        if (take === 0) { for (let i = 0; i < 5; i++) addP("hit", { x: h.x, y: h.y, life: 1300, i, draw: (c, p, u) => { const an = u * 9 + p.i * Math.PI * 2 / 5, r = wid(t) * .3, x = p.x + Math.cos(an) * r, y = p.y + Math.sin(an) * r * .32, s = 7 * t.s; c.globalAlpha = u > .8 ? (1 - u) / .2 : Math.min(1, u * 6); glow(c, x, y, s * 2.4, "255,226,120", .8); c.fillStyle = "#fff6c8"; c.beginPath(); for (let k = 0; k < 10; k++) { const rr = k % 2 ? s * .45 : s, q = -Math.PI / 2 + k * Math.PI / 5; c[k ? "lineTo" : "moveTo"](x + Math.cos(q) * rr, y + Math.sin(q) * rr); } c.closePath(); c.fill(); } }); }
        else if (take === 1) { for (let i = 0; i < nP(C, 14); i++) addP("hit", { x: center(t).x + rnd(-.4, .4) * wid(t), y: h.y + rnd(0, 30), vy: rnd(.12, .26), life: rnd(600, 1000), L: rnd(16, 34) * t.s, draw: (c, p, u) => { c.strokeStyle = `rgba(150,130,255,${.85 * (1 - u)})`; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y + p.L); c.stroke(); } }); lean(t, -7, 260).then(() => lean(t, 0, 500)).catch(() => {}); }
        else { for (let i = 0; i < nP(C, 14); i++) addP("hit", { x: center(t).x + rnd(-.25, .25) * wid(t), y: center(t).y + rnd(-.2, .2) * hgt(t), vx: rnd(-.12, .12), vy: rnd(-.26, -.08), drag: .985, life: rnd(700, 1200), r: rnd(3, 6) * t.s, draw: (c, p, u) => glow(c, p.x, p.y, p.r * 3, BB_BLUE, .9 * (1 - u)) }); gameNum(t, tv(C, "mp"), { resource: "mp" }); } }
      sfx(["stare", "down2", "absorb1"][take] || "down2", .45); if (take !== 2) for (const t of L) clip("054_powerdown_1", feet(t), { scale: t.s * .9 }); await wait(950); } },
    { name: "Back", run: async () => { await backHome(WA(), { quiet: true }); await wait(250); } },
  ] });

def("breach", { who: "blanche", boss: "wm", name: "Breach", icon: "i_breach", tag: "Active · 5 MP · a melee attack that opens the target's guard",
  intro: "One thrust at the weak point. The guard flashes into view, cracks, and gives way: a shield, the armour, or an opening everyone can hit.",
  tune: [TO("take", "The choice", ["Destroy the shield", "Destroy the armour", "Expose"], 0), T("hold", "Aim hold (ms)", 320, 80, 800, 10), T("stop", "Freeze on the crack (ms)", 200, 0, 500, 10), T("zoom", "Camera push (%)", 112, 100, 140, 1), T("shk", "Shake (px)", 7, 0, 24, 1), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "Find the gap", note: "a thin mark closes on the weak point", run: async (C) => { const a = WA(), t = ORC; await stepIn(a, t, 440, "move1"); sfx("stare", .3); reticle(center(t), { r0: 70 * t.s, r1: 14 * t.s, ms: tv(C, "hold"), rgb: BB_STEEL, hold: 80 }); lean(a, -10 * a.baseFlip, 220).catch(() => {}); await wait(tv(C, "hold")); } },
    { name: "The thrust", gate: true, note: "guard flashes in, then cracks", run: async (C) => { const a = WA(), t = ORC, c = center(t), take = moveVariant() ? ["shield", "armor", "expose"].indexOf(moveVariant()) : tv(C, "take"); C.take = take;
      const z = tv(C, "zoom") / 100; if (z > 1) FCAM.to({ x: c.x, y: c.y, z, r: 0 }, 180, EASE.out).catch(() => {});
      lean(a, 16 * a.baseFlip, 70).catch(() => {}); await slide(a, a.dx + face(a) * 20 * a.s, 70, a.dy); sfx("sword4", .5); slashSheet(c, 0, { L: hgt(t) * .55, w: 14 * t.s, rgb: BB_STEEL, ms: 240 }); markGate(); bbFx("bb_spark", { x: c.x, y: c.y + hgt(t) * .12 }, t, .6);
      C.burst = take === 2 ? null : guardBreak(t, { shield: take === 0, rgb: take === 0 ? "190,208,232" : "214,190,150", n: nP(C, 22) }); flash("#fff", .25, 20, 120).catch(() => {}); await hitstop(tv(C, "stop")); } },
    { name: "It gives way", note: "shards fly, or the opening glows", run: async (C) => { const t = ORC, c = center(t); sfx(C.take === 2 ? "down1" : "crash", .6); if (C.burst) { C.burst(); sfx("crack", .45); } shake(tv(C, "shk"), 300).catch(() => {}); hitReact(t, "strong");
      if (C.take === 2) { impactRays(c, nP(C, 12), 10, 130 * t.s, 420, BB_RED); ring(c, { rgb: BB_RED, r0: 60 * t.s, r1: 18 * t.s, ms: 600, sy: 1, w: 4, layer: "hit" }); for (let i = 0; i < nP(C, 16); i++) ember("hit", c.x + rnd(-20, 20), c.y + rnd(-26, 26), BB_RED, { life: rnd(700, 1200) }); }
      clip("054_powerdown_1", feet(t), { scale: t.s * .9 }); await wait(800); } },
    { name: "Back", run: async (C) => { FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 420, EASE.sine).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

def("crossfire", { who: "zarg", boss: "ss", name: "Crossfire", icon: "i_crossfire", tag: "Reaction · MP = the attack's Accuracy Result · a ranged attack fails",
  intro: "The enemy's shot is already in the air. One breath, one shot, and the two meet halfway in a burst of sparks. The broken arrow spins to the floor.",
  rules: "It plays when the player accepts. The enemy's draw before it is a stand-in; its attack then shows MISS on everyone it targeted.",
  tune: [T("slow", "Slow-motion flight (ms)", 620, 250, 1400, 10), T("meet", "Where they meet (% of the way from the shooter)", 48, 20, 80, 1), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("spk", "Sparks", 26, 0, 80, 2), T("shk", "Shake (px)", 5, 0, 20, 1), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "The world slows", note: "dim, the shot hangs in the air", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 240, "#080a14").catch(() => {}); sfx("stare", .4); lean(a, -5 * a.baseFlip, 220).catch(() => {}); edgeGlint(a, { ms: 360, rgb: BB_GOLD });
      const s = center(ORC), v = moveTarget(1) && moveTarget(1) !== ORC ? center(moveTarget(1)) : center(a); C.s = { x: s.x + face(ORC) * wid(ORC) * .3, y: s.y }; C.v = v; const k = tv(C, "meet") / 100; C.m = { x: lerp(C.s.x, v.x, k), y: lerp(C.s.y, v.y, k) };
      C.fl = fly(C.s, C.m, { ms: tv(C, "slow"), ease: EASE.lin, draw: SHAPE.arrow(60, "255,150,120") }); await wait(tv(C, "slow") - 170); } },
    { name: "One shot", note: "muzzle flash, a streak to the arrow", run: async (C) => { const a = WA(), p = hand(a); sfx("gunshot", .6); muzzle(a, .5); tracer(p, C.m, BB_GOLD, 190); slide(a, -face(a) * 10, 80, a.dy).then(() => slide(a, 0, 220, 0)).catch(() => {}); await wait(170); } },
    { name: "They meet", gate: true, note: "burst of sparks, the arrow breaks and falls", run: async (C) => { await C.fl; const m = C.m; markGate(); sfx("parry", .6); bbFx("bb_parry", { x: m.x, y: m.y + 46 }, ORC, .7); flash("#fff3d0", .35, 25, 170).catch(() => {}); sparks(m, Math.round(tv(C, "spk") * dens(C)), BB_GOLD, 1.2); impactRays(m, nP(C, 10), 8, 120, 260, "255,240,200"); shake(tv(C, "shk"), 200).catch(() => {});
      for (const dir of [-1, 1]) fly(m, { x: m.x + dir * 64, y: m.y + 120 }, { ms: 620, arc: 70, spin: dir * .3, draw: (c) => { c.globalCompositeOperation = "source-over"; c.strokeStyle = "#6b4a2a"; c.lineWidth = 3; c.beginPath(); c.moveTo(-15, 0); c.lineTo(15, 0); c.stroke(); if (dir > 0) { c.fillStyle = "#dfe4ea"; c.beginPath(); c.moveTo(22, 0); c.lineTo(12, -5); c.lineTo(12, 5); c.fill(); } } }).catch(() => {});
      await wait(640); sfx("key", .25); fdim(0, 300).catch(() => {}); lean(WA(), 0, 260).catch(() => {}); await wait(320); } },
  ] });

def("hawkeye", { who: "zarg", boss: "ss", name: "Hawkeye", icon: "i_hawkeye", tag: "After Guard without cover · take aim, or a snap shot",
  intro: "Behind the guard, the eye finds its mark. Take aim and the next ranged attack hits harder, or fire at once.",
  rules: "Take aim: the reticle closes on the shooter's own line of sight and the buff beat plays. Snap shot: the opening ships; the shot itself is the weapon's own animation (a stand-in here).",
  tune: [TO("take", "The choice", ["Take aim", "Snap shot"], 0), T("eye", "Eye-glint time (ms)", 460, 200, 1000, 10), T("ret", "Reticle time (ms)", 760, 300, 1500, 10), T("dim", "Scene dim (%)", 35, 0, 70, 5), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "The eye", note: "a star glint at eye level", run: async (C) => { const a = WA(), e = { x: OX(a) + face(a) * wid(a) * .08, y: OY(a) - hgt(a) * .8 }; fdim(tv(C, "dim") / 100, 240, "#080a14").catch(() => {}); sfx("flash2", .4);
      addP("hit", { x: e.x, y: e.y, life: tv(C, "eye"), draw: (c, p, u) => { const s = Math.sin(u * Math.PI) * 34 * a.s; glow(c, p.x, p.y, s * 1.3, BB_GOLD, .9); c.fillStyle = "#fff"; for (const [w, h] of [[1.5, .1], [.1, 1]]) { c.beginPath(); c.moveTo(p.x - s * w, p.y); c.lineTo(p.x, p.y - s * h); c.lineTo(p.x + s * w, p.y); c.lineTo(p.x, p.y + s * h); c.closePath(); c.fill(); } } }); await wait(tv(C, "eye")); } },
    { name: "Aim / fire", gate: true, note: "aim: the line of sight and the buff beat · snap: the reticle snaps shut", run: async (C) => { const a = WA(), v = moveVariant(), snap = v ? v === "snap" : tv(C, "take") === 1;
      if (snap) { const c = center(ORC); sfx("cursor", .4); reticle(c, { r0: 90 * ORC.s, r1: 22 * ORC.s, ms: tv(C, "ret") * .45, hold: 100 }); await wait(tv(C, "ret") * .45); markGate(); sfx("key", .4); await wait(140); }
      else { const ms = tv(C, "ret"), at = { x: OX(a) + face(a) * wid(a) * .75, y: OY(a) - hgt(a) * .62 }; reticle(at, { r0: 84 * a.s, r1: 24 * a.s, ms, rgb: BB_GOLD, hold: 260 }); sfx("cursor", .35); await wait(ms); markGate(); sfx("decide", .4); buffBeat(a); twinkles(at, { n: nP(C, 6), r: 26, rgb: BB_GOLD }); flashActor(a, "#ffe1a8", 320).catch(() => {}); await wait(620); } 
      fdim(0, 260).catch(() => {}); } },
  ] });

def("tempest", { who: "blanche", boss: "wh", name: "Tempest Strike", icon: "i_tempest", tag: "Heroic · a Multi attack focused on one creature",
  intro: "Every strike the attack could have spread over the field falls on one creature: cuts from all sides, a held breath, and one great cross that lands the damage.",
  rules: "It plays on a melee attack with Multi that targets one creature. The last cut is the hit; the cuts before it are the same attack, so there is one damage number.",
  tune: [T("cuts", "Cuts before the last", 4, 2, 8, 1), T("gap", "Time between cuts (ms)", 130, 70, 320, 5), T("hold", "Held breath (ms)", 260, 0, 700, 10), T("stop", "Freeze on the last cut (ms)", 130, 0, 400, 10), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("zoom", "Camera push (%)", 114, 100, 145, 1), T("shk", "Shake (px)", 11, 0, 26, 1), T("dmg", "Damage, example", 38, 5, 120, 1), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "Focus", note: "the others dim, the blade gathers wind", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 320, "#070a14").catch(() => {}); sfx("wind7", .4); edgeGlint(a, { ms: 420 }); windWisps(hand(a), { n: nP(C, 12), r: 150 * a.s, rgb: BB_STEEL, ms: 520 }); await wait(520); } },
    { name: "The storm", note: "cuts from every side, all on one creature", run: async (C) => { const a = WA(), t = ORC, n = tv(C, "cuts"), c = center(t), z = tv(C, "zoom") / 100; await stepIn(a, t, 340, "dash"); if (z > 1) FCAM.to({ x: c.x, y: c.y, z, r: 0 }, n * tv(C, "gap") + 200, EASE.sine).catch(() => {});
      for (let i = 0; i < n; i++) { const an = -.6 + i * 2.4, j = { x: c.x + rnd(-14, 14) * t.s, y: c.y + rnd(-22, 22) * t.s }; sfx(i % 2 ? "swingf" : "swingd", .4); lean(a, (i % 2 ? -12 : 14) * a.baseFlip, 60).catch(() => {}); afterimage(a, { opacity: .35, ms: 220 });
        slashSheet(j, an, { L: hgt(t) * .7, w: 18 * t.s, rgb: BB_STEEL, ms: 260 }); sparks(j, nP(C, 5), BB_STEEL, .7); hitReact(t, "normal"); shake(3, 90).catch(() => {}); await wait(tv(C, "gap")); }
      sfx("wind4", .3); lean(a, -18 * a.baseFlip, 180).catch(() => {}); edgeGlint(a, { ms: 240 }); await wait(tv(C, "hold")); } },
    { name: "The last cut", gate: true, note: "one great cross, one number", run: async (C) => { const a = WA(), t = ORC, c = center(t), r = moveCheck(t, () => ({ hit: true })); await lean(a, 22 * a.baseFlip, 80); sfx("slashL", .6); sfx("sword5", .35);
      bbFx("bb_xslash", { x: c.x - wid(t) * .25, y: c.y + hgt(t) * .42 }, t, 1.25); slashSheet(c, -.7, { L: hgt(t) * 1.15, w: 34 * t.s, rgb: BB_STEEL, ms: 420 }); slashSheet(c, .7, { L: hgt(t) * 1.15, w: 34 * t.s, rgb: BB_STEEL, ms: 420 }); markGate();
      if (r.hit) { flash("#fff", .45, 25, 200).catch(() => {}); impactRays(c, nP(C, 20), 20, 300 * t.s, 340, "220,236,255"); sparks(c, nP(C, 24), BB_STEEL, 1.2); clip("006_slash_physical", c, { scale: t.s * 1.2, z: 4000 }); gameNum(t, tv(C, "dmg"), { crit: r.crit }); npcBar(t, 240, 240 - tv(C, "dmg"), 240); hitReact(t, "strong"); shake(tv(C, "shk"), 380).catch(() => {}); }
      else { gameNum(t, 0, { kind: "miss" }); slide(t, -face(t) * 16 * t.s, 80, t.dy).then(() => slide(t, 0, 160, t.dy)).catch(() => {}); }
      await hitstop(tv(C, "stop")); await wait(520); } },
    { name: "Back", run: async () => { fdim(0, 380).catch(() => {}); FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 420, EASE.sine).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });
