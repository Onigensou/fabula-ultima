// ═════════ Core book skills, wave 3 — HOST-NEUTRAL (move-engine). Loads after core-martial head + takeover and core-heroic.
// Volcano, Comet (Heroic spells), Magic Guard (a spell stopped), Predictable! and Iron Forest (an action type taxed),
// Mathemagic (a spell spreads to every matching die), Triple Slash (three blades, one run-up).
// No floating text. Numbers, statuses and the "Negated" card are the game's own.
Object.assign(GROUPS, { sp: "Heroic spells", rx: "Reactions", lm: "Loremaster · Heroic", wm3: "Weaponmaster · Heroic" });
const W3_FIRE = "255,120,40", W3_MAGMA = "255,70,20", W3_ASTRAL = "190,160,255", W3_VOID = "40,20,80", W3_SEAL = "150,190,255", W3_IRON = "200,210,225", W3_GOLD = "255,214,120";
// the choice a solo move shows: the game's (BB_PLAN.take), else the page slider
const w3Take = (C, k = "mode") => (BB_PLAN && BB_PLAN.take != null ? Number(BB_PLAN.take) : tv(C, k));
const w3Targets = (C, all) => (all ? foeList() : [ORC]);
// a glyph for an action type (no letters): 0 Attack sword · 1 Guard shield · 2 Objective bang · 3 Spell book · 4 Skill burst
function actionGlyph(c, x, y, s, kind, rgb, a = 1) { c.save(); c.translate(x, y); c.strokeStyle = `rgba(${rgb},${a})`; c.fillStyle = `rgba(${rgb},${a})`; c.lineWidth = Math.max(2, s * .12);
  if (kind === 0) { c.beginPath(); c.moveTo(-s * .5, s * .5); c.lineTo(s * .45, -s * .45); c.stroke(); c.beginPath(); c.moveTo(-s * .35, s * .15); c.lineTo(-s * .15, s * .35); c.stroke(); }
  else if (kind === 1) { c.beginPath(); c.moveTo(0, -s * .5); c.lineTo(s * .42, -s * .3); c.lineTo(s * .35, s * .2); c.lineTo(0, s * .52); c.lineTo(-s * .35, s * .2); c.lineTo(-s * .42, -s * .3); c.closePath(); c.stroke(); }
  else if (kind === 2) { c.fillRect(-s * .08, -s * .5, s * .16, s * .62); c.beginPath(); c.arc(0, s * .38, s * .1, 0, Math.PI * 2); c.fill(); }
  else if (kind === 3) { c.strokeRect(-s * .45, -s * .35, s * .9, s * .7); c.beginPath(); c.moveTo(0, -s * .35); c.lineTo(0, s * .35); c.stroke(); }
  else { for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4; c.beginPath(); c.moveTo(Math.cos(an) * s * .15, Math.sin(an) * s * .15); c.lineTo(Math.cos(an) * s * (i % 2 ? .32 : .5), Math.sin(an) * s * (i % 2 ? .32 : .5)); c.stroke(); } }
  c.restore(); }
const ACTION_TYPES = ["Attack", "Guard", "Objective", "Spell", "Skill"];
// a seal that settles over a body: two counter-turning rings, ticks, the action glyph in the middle; returns stop()
function taxSeal(t, kind, { rgb = W3_SEAL, ms = 1400 } = {}) { const c0 = { x: OX(t), y: OY(t) - hgt(t) * .55 }, R = hgt(t) * .34; let on = true;
  addP("hit", { x: c0.x, y: c0.y, life: ms, draw: (c, p, u) => { const k = Math.min(1, u * 5) * (on ? 1 : .0) * (u > .8 ? (1 - u) / .2 : 1), r = R * (1.6 - .6 * EASE.out(Math.min(1, u * 2.5)));
    c.strokeStyle = `rgba(${rgb},${.85 * k})`; c.lineWidth = 3; for (const [rr, rot] of [[r, u * 3], [r * .78, -u * 4]]) { c.beginPath(); c.arc(p.x, p.y, rr, rot, rot + Math.PI * 1.6); c.stroke(); }
    for (let i = 0; i < 12; i++) { const an = i * Math.PI / 6 + u * 2; c.beginPath(); c.moveTo(p.x + Math.cos(an) * r * 1.05, p.y + Math.sin(an) * r * 1.05); c.lineTo(p.x + Math.cos(an) * r * 1.18, p.y + Math.sin(an) * r * 1.18); c.stroke(); }
    glow(c, p.x, p.y, r * .5, rgb, .35 * k); actionGlyph(c, p.x, p.y, r * .7, kind, "255,255,255", k); } });
  return () => { on = false; }; }

// ═════════ Volcano (Elementalist Heroic spell): 50 Fire to one, or 30 Fire to every enemy; ignores Resistances and Immunities.
def("volcano", { status: "new", who: "hina", boss: "sp", foes: 2, name: "Volcano", icon: "i_volcano", tag: "Heroic spell · one creature, or every enemy",
  intro: "The caster calls the planet's fury: the ground cracks red under the foes, then magma erupts as pillars of fire. One great pillar on a single creature, or a pillar under every enemy.",
  rules: "The menu picks one creature (50) or every enemy (30). Ignores Resistances and Immunities; numbers are the game's.",
  tune: [TO("mode", "The choice", ["One creature", "Every enemy"], 1), TO("res", "Result", RES_MULTI, 0), T("charge", "Charge time (ms)", 900, 400, 1600, 20), T("crack", "Ground crack time (ms)", 520, 200, 1000, 20), T("gap", "Time between pillars (ms)", 140, 40, 400, 10), T("shk", "Shake (px)", 14, 0, 30, 1), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("dmg", "Damage, example", 30, 10, 80, 1), TP()],
  beats: [
    { name: "Call the fire", note: "a red glow climbs the caster", run: async (C) => { const a = WA(), all = w3Take(C) === 1; C.L = w3Targets(C, all); C.R = bbResults(C, C.L, true);
      fdim(tv(C, "dim") / 100, 360, "#1a0600").catch(() => {}); sfx("fire1", .4); sfx("magic3", .3); lean(a, -6 * a.baseFlip, 300).catch(() => {});
      ring(feet(a), { rgb: W3_FIRE, r0: 10, r1: 120, ms: tv(C, "charge"), w: 4, s: a.s }); for (let i = 0; i < nP(C, 18); i++) ember("hit", OX(a) + rnd(-.4, .4) * wid(a), OY(a) - rnd(0, .4) * hgt(a), W3_FIRE, { life: rnd(500, 900) });
      flashActor(a, "#ffb070", tv(C, "charge")).catch(() => {}); rumble(true); await wait(tv(C, "charge")); } },
    { name: "The ground cracks", note: "red seams under every target", run: async (C) => { sfx("earth2", .5);
      for (const t of C.L) { crack(feet(t), t.s * 1.4); addP("ground", { x: OX(t), y: OY(t), life: tv(C, "crack") + 600, draw: (c, p, u) => { const k = Math.min(1, u * 3); c.fillStyle = `rgba(${W3_MAGMA},${.35 * k})`; c.beginPath(); c.ellipse(p.x, p.y, wid(t) * .7, wid(t) * .2, 0, 0, Math.PI * 2); c.fill(); } }); }
      shake(4, tv(C, "crack")).catch(() => {}); await wait(tv(C, "crack")); } },
    { name: "Eruption", gate: true, note: "a pillar of magma on each target", run: async (C) => { rumble(false); let first = true;
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], r = C.R[i]; sfx(i ? "explosion2" : "explosion1", .5); sfx("fire3", .4);
        bbStopAfter(bbFx("fire_pillar", feet(t), t, C.L.length > 1 ? 1.1 : 1.45), 1300, 300); if (first) { markGate(); first = false; flash("#ffd0a0", .4, 20, 220).catch(() => {}); }
        if (r.hit) { gameNum(t, tv(C, "dmg") + (C.L.length > 1 ? 0 : 20), { element: "fire" }); hitReact(t, "strong"); npcBar(t, 240, 200, 240); } else gameNum(t, 0, { kind: "miss" });
        for (let k = 0; k < nP(C, 14); k++) ember("hit", OX(t) + rnd(-.4, .4) * wid(t), OY(t) - rnd(0, .8) * hgt(t), W3_FIRE, { life: rnd(600, 1100) });
        shake(tv(C, "shk"), 300).catch(() => {}); await wait(tv(C, "gap")); }
      await wait(900); } },
    { name: "Settle", run: async () => { fdim(0, 500).catch(() => {}); lean(WA(), 0, 200).catch(() => {}); await wait(400); } },
  ] });

// ═════════ Comet (Entropist Heroic spell): 60 to one, or 40 to every enemy; no type, ignores Resistances and Immunities.
def("comet", { status: "new", who: "hina", boss: "sp", foes: 2, name: "Comet", icon: "i_comet", tag: "Heroic spell · typeless · one creature, or every enemy",
  intro: "A rift to the Cosmos tears open above the field. Astral debris falls through it in white-violet streaks and strikes each target; the rift closes behind them.",
  rules: "The menu picks one creature (60) or every enemy (40). No damage type, ignores Resistances and Immunities.",
  tune: [TO("mode", "The choice", ["One creature", "Every enemy"], 1), TO("res", "Result", RES_MULTI, 0), T("open", "Rift opening (ms)", 900, 400, 1600, 20), T("fall", "Fall time (ms)", 420, 200, 800, 10), T("gap", "Time between falls (ms)", 180, 60, 500, 10), T("rocks", "Debris per target", 3, 1, 6, 1), T("shk", "Shake (px)", 14, 0, 30, 1), T("dim", "Scene dim (%)", 60, 0, 85, 5), T("dmg", "Damage, example", 40, 10, 90, 1), TP()],
  beats: [
    { name: "The rift opens", note: "the sky darkens, a portal above the foes", run: async (C) => { const a = WA(), all = w3Take(C) === 1; C.L = w3Targets(C, all); C.R = bbResults(C, C.L, true);
      fdim(tv(C, "dim") / 100, 420, "#08041a").catch(() => {}); sfx("magic4", .4); sfx("darkness2", .35); lean(a, -8 * a.baseFlip, 300).catch(() => {});
      const cx = C.L.reduce((s, t) => s + OX(t), 0) / C.L.length, top = Math.max(70, Math.min(...C.L.map((t) => OY(t) - hgt(t))) - 70); C.rift = { x: cx, y: top }; C.riftOpen = 1;
      const open = tv(C, "open"), R = 150;
      // the rift: a violet ellipse with a dark heart and turning streaks; it grows open, holds, and folds shut when riftOpen drops
      C.riftK = 0; addP("hit", { x: cx, y: top, life: open + C.L.length * (tv(C, "rocks") * 70 + tv(C, "fall") + tv(C, "gap")) + 1500, draw: (c, p, u) => { C.riftK = C.riftOpen ? Math.min(1, C.riftK + .04) : Math.max(0, C.riftK - .06); const k = EASE.out(C.riftK); if (k <= 0) return; const t = u * 4000;
        c.save(); c.translate(p.x, p.y); c.scale(1, .32); glow(c, 0, 0, R * 1.5 * k, W3_ASTRAL, .35); c.fillStyle = `rgba(${W3_VOID},${.95 * k})`; c.beginPath(); c.arc(0, 0, R * k, 0, Math.PI * 2); c.fill();
        c.strokeStyle = `rgba(${W3_ASTRAL},${.9 * k})`; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, R * k, 0, Math.PI * 2); c.stroke();
        for (let i = 0; i < 7; i++) { const an = i * Math.PI * 2 / 7 + t / 420; c.strokeStyle = `rgba(255,255,255,${.5 * k})`; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, R * k * (.4 + (i % 3) * .18), an, an + .9); c.stroke(); }
        c.restore(); } });
      twinkles({ x: cx, y: top }, { n: nP(C, 16), r: 160, rgb: W3_ASTRAL }); await wait(open); } },
    { name: "Debris falls", gate: true, note: "streaks of light strike each target", run: async (C) => { let first = true;
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], r = C.R[i], n = tv(C, "rocks");
        for (let k = 0; k < n; k++) { const q = { x: center(t).x + rnd(-30, 30) * t.s, y: center(t).y + rnd(-20, 20) * t.s }, p = { x: C.rift.x + rnd(-60, 60), y: C.rift.y };
          sfx("wind4", .25); fly(p, q, { ms: tv(C, "fall"), ease: EASE.in, draw: (c) => { glow(c, 0, 0, 22, W3_ASTRAL, .9); glow(c, 0, 0, 9, "255,255,255", 1); c.fillStyle = `rgba(${W3_ASTRAL},.45)`; bladePoly(c, 0, 0, -70, 0, 12); } })
            .then(() => { bbStopAfter(bbFx("light_smite", feet(t), t, .7), 700, 200); sparks(q, nP(C, 8), W3_ASTRAL, 1); shake(tv(C, "shk") * .6, 160).catch(() => {}); sfx(k % 2 ? "explosion2" : "explosion1", .4); }).catch(() => {});
          await wait(70); }
        await wait(tv(C, "fall")); if (first) { markGate(); first = false; flash("#e8dcff", .45, 20, 220).catch(() => {}); }
        if (r.hit) { gameNum(t, tv(C, "dmg") + (C.L.length > 1 ? 0 : 20), { element: "none" }); hitReact(t, "strong"); npcBar(t, 240, 190, 240); } else gameNum(t, 0, { kind: "miss" });
        shake(tv(C, "shk"), 320).catch(() => {}); await wait(tv(C, "gap")); }
      await wait(700); } },
    { name: "The rift closes", run: async (C) => { C.riftOpen = 0; sfx("magic1", .3); fdim(0, 500).catch(() => {}); lean(WA(), 0, 200).catch(() => {}); await wait(500); } },
  ] });

// ═════════ Magic Guard: from behind the guard, an enemy's spell is caught and shattered (the game shows "Negated" on its card).
def("magicguard", { status: "new", who: "hina", boss: "rx", foes: 1, name: "Magic Guard", icon: "i_magicguard", tag: "Reaction · stop an enemy's spell (10 + its MP)",
  intro: "The enemy's spell is already gathering. The guard flares into a ring of runes around the caster's spell, closes on it, and breaks it apart before it can leave their hands.",
  rules: "Plays from the guard (the Magic Guard owner) at the enemy's spell. The enemy's casting at the start is a stand-in.",
  tune: [T("catch", "Rune ring closing (ms)", 520, 250, 1000, 10), T("hold", "Hold before the break (ms)", 160, 0, 500, 10), T("shk", "Shake (px)", 6, 0, 20, 1), TP()],
  beats: [
    { name: "Catch", note: "a ring of runes closes on the gathering spell", run: async (C) => { const a = WA(), t = ORC, o = { x: OX(t) + face(t) * wid(t) * .3, y: OY(t) - hgt(t) * .8 }; C.o = o;
      sfx("magic2", .4); flashActor(a, "#d8e8ff", 260).catch(() => {}); lean(a, 6 * a.baseFlip, 160).catch(() => {});
      fly(hand(a), o, { ms: 220, ease: EASE.out, draw: (c) => { glow(c, 0, 0, 14, W3_SEAL, .9); } }).catch(() => {}); await wait(200);
      addP("hit", { x: o.x, y: o.y, life: tv(C, "catch") + tv(C, "hold") + 120, draw: (c, p, u) => { const L = tv(C, "catch") + tv(C, "hold") + 120, tt = u * L, k = Math.min(1, tt / tv(C, "catch")), r = lerp(90, 34, EASE.out(k)) * t.s;
        c.strokeStyle = `rgba(${W3_SEAL},.9)`; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.stroke(); for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4 + tt / 300; actionGlyph(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r, 10 * t.s, 4, W3_SEAL, .9); } } });
      sfx("cursor", .35); await wait(tv(C, "catch")); await wait(tv(C, "hold")); } },
    { name: "Break", gate: true, note: "the spell shatters", run: async (C) => { const t = ORC, o = C.o; markGate(); sfx("crack", .55); sfx("cancel2", .4);
      bbFx("sym_break_forbiddance", { x: o.x, y: o.y + 40 * t.s }, t, .8); shards("hit", o, W3_SEAL, nP(C, 22), .9); impactRays(o, nP(C, 10), 10, 150 * t.s, 300, W3_SEAL); flash("#e0ecff", .3, 20, 160).catch(() => {});
      shake(tv(C, "shk"), 220).catch(() => {}); lean(t, -10 * t.baseFlip, 120).then(() => lean(t, 0, 260)).catch(() => {}); fdim(0, 300).catch(() => {}); lean(WA(), 0, 200).catch(() => {}); await wait(700); } },
  ] });

// ═════════ Predictable! (Loremaster Heroic): read the creature, seal one action type (it costs 20 MP more until your next turn).
def("predictable", { status: "new", who: "zarg", boss: "lm", foes: 1, name: "Predictable!", icon: "i_predictable", tag: "Skill · one action type costs 20 MP more",
  intro: "The Loremaster reads the creature: thin lines of light trace its stance, then a seal bearing the action they foresee settles over it.",
  rules: "The glyph in the seal is the chosen action type (sword Attack, shield Guard, ! Objective, book Spell, burst Skill). The game's status shows the tax.",
  tune: [TO("kind", "The action type", ACTION_TYPES, 0), T("read", "Reading time (ms)", 800, 300, 1500, 20), T("lines", "Lines of light", 6, 2, 12, 1), T("seal", "Seal time (ms)", 1200, 600, 2200, 20), TP()],
  beats: [
    { name: "Read", note: "an eye-glint, lines of light trace the target", run: async (C) => { const a = WA(), t = ORC, e = { x: OX(a) + face(a) * wid(a) * .08, y: OY(a) - hgt(a) * .8 }; sfx("stare", .35); sfx("magic1", .25);
      addP("hit", { x: e.x, y: e.y, life: 360, draw: (c, p, u) => { const s = Math.sin(u * Math.PI) * 24 * a.s; glow(c, p.x, p.y, s, W3_GOLD, .9); } });
      for (let i = 0; i < tv(C, "lines"); i++) { const y0 = OY(t) - hgt(t) * rnd(.1, .9), dir = i % 2 ? 1 : -1;
        addP("hit", { x: OX(t), y: y0, life: tv(C, "read") * .7, draw: (c, p, u) => { const w = wid(t) * .7, k = Math.sin(u * Math.PI); c.strokeStyle = `rgba(${W3_GOLD},${.8 * k})`; c.lineWidth = 2; c.beginPath(); c.moveTo(p.x - w * dir, p.y); c.lineTo(p.x - w * dir + 2 * w * dir * EASE.out(Math.min(1, u * 1.6)), p.y); c.stroke(); } });
        await wait(tv(C, "read") / tv(C, "lines")); } } },
    { name: "Seal", gate: true, note: "the seal of the foreseen action settles", run: async (C) => { const t = ORC; const kind = BB_PLAN && BB_PLAN.take != null ? Number(BB_PLAN.take) : tv(C, "kind");
      markGate(); sfx("decide", .4); sfx("magic2", .35); taxSeal(t, kind, { ms: tv(C, "seal") }); bbStopAfter(bbFx("sym_bind_indigo", feet(t), t, .9), 900, 300); squash(t, .97, 1.03, 160).then(() => squash(t, 1, 1, 260)).catch(() => {}); await wait(tv(C, "seal")); } },
  ] });

// ═════════ Iron Forest (Weaponmaster Heroic): a spear strike that splits into a forest of iron around the target; half damage,
// and the chosen action type costs 10 MP more. A strike takeover (one run-up), like Bone Crusher.
def("ironforest", { status: "new", who: "blanche", boss: "wm3", foes: 1, name: "Iron Forest", icon: "i_ironforest", tag: "Strike · spear · half damage, one action type costs 10 MP more",
  intro: "One run-up, one thrust; the spear's shadow splits into a forest of iron shafts that burst from the ground around the target and pin its next move.",
  rules: "Replaces the attack's animation (strike slot). Spear only; the weapon's own hit. The seal's glyph is the chosen action type.",
  tune: [TO("kind", "The action type", ACTION_TYPES, 0), TO("res", "Result", RES_ONE, 0), T("spikes", "Iron shafts", 9, 4, 16, 1), T("rise", "Shafts rising (ms)", 360, 150, 700, 10), T("stop", "Freeze on the hit (ms)", 140, 0, 400, 10), T("shk", "Shake (px)", 10, 0, 26, 1), T("dmg", "Half damage, example", 9, 2, 40, 1), TP()],
  beats: [
    { name: "One run-up", run: async (C) => { const a = WA(), t = ORC; C.r = bbResults(C, [t])[0]; C.w = BB_MELEE[2]; if (!C.r.hit) { await bbPlainMiss(a, [t], C.w, false); return; } sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const f = front(t, 96); await trailMove(a, f.x, f.y, 330); } },
    { name: "Thrust, the forest rises", gate: true, note: "iron shafts burst from the ground around the target", run: async (C) => { if (!C.r.hit) return; const a = WA(), t = ORC, c = center(t);
      await lean(a, -8 * a.baseFlip, 90); sfx("swingf", .45); await slide(a, a.dx + face(a) * 22 * a.s, 70, a.dy); slashSheet(c, 0, { L: hgt(t) * .7, w: 12 * t.s, rgb: W3_IRON, ms: 220 }); markGate(); bbLand(t, C.r, C.w, tv(C, "dmg"));
      sfx("earth3", .5); sfx("sword4", .4); const n = tv(C, "spikes");
      for (let i = 0; i < n; i++) { const an = (i / n) * Math.PI * 2, x = OX(t) + Math.cos(an) * wid(t) * .75, y = OY(t) + Math.sin(an) * wid(t) * .22, L = hgt(t) * rnd(.45, .8), lean0 = Math.cos(an) * .35;
        addP(y > OY(t) ? "hit" : "ground", { x, y, life: tv(C, "rise") + 900, draw: (cx, p, u) => { const tt = u * (tv(C, "rise") + 900), k = EASE.out(Math.min(1, tt / tv(C, "rise"))), out = tt > tv(C, "rise") + 600 ? 1 - (tt - tv(C, "rise") - 600) / 300 : 1, h = L * k;
          cx.strokeStyle = `rgba(${W3_IRON},${out})`; cx.lineWidth = 5 * t.s; cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x + lean0 * h * .3, p.y - h); cx.stroke();
          cx.fillStyle = `rgba(255,255,255,${out})`; cx.beginPath(); cx.moveTo(p.x + lean0 * h * .3, p.y - h - 12 * t.s); cx.lineTo(p.x + lean0 * h * .3 + 5 * t.s, p.y - h + 4); cx.lineTo(p.x + lean0 * h * .3 - 5 * t.s, p.y - h + 4); cx.closePath(); cx.fill(); } }); }
      dustBurst(feet(t), { n: nP(C, 14), s: t.s }); shake(tv(C, "shk"), 300).catch(() => {}); npcBar(t, 240, 240 - tv(C, "dmg"), 240); await hitstop(tv(C, "stop"));
      const kind = BB_PLAN && BB_PLAN.takes && BB_PLAN.takes.ironforest ? Math.max(0, ["attack", "guard", "objective", "spell", "skill"].indexOf(BB_PLAN.takes.ironforest[0])) : tv(C, "kind");
      sfx("decide", .35); taxSeal(t, kind, { rgb: W3_IRON, ms: 1100 }); await wait(900); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async (C) => { if (C.r && C.r.hit) await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });

// ═════════ Mathemagic (Loremaster Heroic): before the spell, its reach is computed: a lattice spreads over the field and
// lights every creature whose die matches (friend or foe), then the spell plays as usual.
def("mathemagic", { status: "new", who: "hina", boss: "lm", foes: 2, name: "Mathemagic", icon: "i_mathemagic", tag: "Before a spell · it reaches every matching die",
  intro: "The spell's single target becomes a formula. A lattice of light spreads over the field from the caster, and every creature whose Attribute die matches the choice lights up, friend or foe, before the spell itself plays on all of them.",
  rules: "Plays before the spell's own animation (the stand-in spark after it). Who lights up is the game's count; here two foes and one ally.",
  tune: [T("spread", "Lattice spreading (ms)", 900, 400, 1600, 20), T("light", "Each creature lights (ms)", 140, 40, 400, 10), T("grid", "Lattice size", 7, 4, 12, 1), TP()],
  beats: [
    { name: "The formula", note: "a lattice spreads from the caster", run: async (C) => { const a = WA(), o = feet(a), ms = tv(C, "spread"), g = tv(C, "grid"); sfx("magic3", .4); sfx("cursor", .3);
      addP("ground", { x: o.x, y: o.y, life: ms + 900, draw: (c, p, u) => { const tt = u * (ms + 900), k = EASE.out(Math.min(1, tt / ms)), out = tt > ms + 500 ? 1 - (tt - ms - 500) / 400 : 1, R = 900 * k;
        c.strokeStyle = `rgba(${W3_GOLD},${.35 * out})`; c.lineWidth = 1.5; for (let i = -g; i <= g; i++) { c.beginPath(); c.moveTo(p.x - R, p.y + i * 26); c.lineTo(p.x + R * .2, p.y + i * 26); c.stroke(); c.beginPath(); c.moveTo(p.x - i * 90, p.y - R * .3); c.lineTo(p.x - i * 90, p.y + R * .3); c.stroke(); } } });
      await wait(ms); } },
    { name: "Every match lights", gate: true, note: "lines to each matching creature", run: async (C) => { const a = WA(), list = foeList(); /* page: one ally matches too (the game: its own targets) */ if (!BB_PLAN && typeof ACT !== "undefined" && ACT.blanche) list.push(ACT.blanche); markGate();
      for (const t of list) { sfx("key", .3); const h = hand(a), q = center(t);
        addP("hit", { x: h.x, y: h.y, life: 900, draw: (c, p, u) => { const k = Math.min(1, u * 4) * (u > .7 ? (1 - u) / .3 : 1); c.strokeStyle = `rgba(${W3_GOLD},${.8 * k})`; c.lineWidth = 2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke(); } });
        ring(feet(t), { rgb: W3_GOLD, r0: 60, r1: 20, ms: 600, w: 3, s: t.s }); flashActor(t, "#ffe9b0", 300).catch(() => {}); await wait(tv(C, "light")); }
      await wait(500); } },
  ] });

// ═════════ Triple Slash (Weaponmaster Heroic): with three daggers / swords, one run-up and one strike with each blade.
def("tripleslash", { status: "new", who: "keren", boss: "wm3", foes: 1, name: "Triple Slash", icon: "i_tripleslash", tag: "Attack with three blades · three strikes, HR 0",
  intro: "Two blades in hand and a third from the armor slot: one run-up, then three quick strikes, main, off-hand and the third blade, each with its own hit.",
  rules: "Replaces the attack's animation. Each strike has its own Accuracy Check and number (two-weapon rules: HR counts as 0, no Multi).",
  tune: [TO("res", "Results", ["All hit", "The second misses", "All miss"], 0), T("gap", "Time between strikes (ms)", 200, 90, 450, 10), T("run", "Run-up time (ms)", 320, 200, 600, 10), T("dmg", "Damage per strike, example", 11, 3, 40, 1), TP()],
  beats: [
    { name: "One run-up", run: async (C) => { const a = WA(), t = ORC; sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const f = front(t, 92); await trailMove(a, f.x, f.y, tv(C, "run")); } },
    { name: "Three blades", gate: true, note: "main, off-hand, the third", run: async (C) => { const a = WA(), t = ORC, w = BB_MELEE[0], m = tv(C, "res"), R = [0, 1, 2].map((i) => moveCheck(t, () => ({ hit: m === 0 || (m === 1 && i !== 1) })));
      const angs = [-.5, .6, -1.2]; let first = true;
      for (let i = 0; i < 3; i++) { await lean(a, (i % 2 ? 14 : -12) * a.baseFlip, 70); sfx(i === 2 ? "slashL" : w.swing, .4); afterimage(a, { opacity: .35, ms: 200 });
        slashSheet(center(t), angs[i], { L: hgt(t) * .8, w: (i === 2 ? 26 : 18) * t.s, rgb: i === 2 ? "255,236,200" : BB_STEEL, ms: 260 }); if (first) { markGate(); first = false; }
        bbLand(t, R[i], w, tv(C, "dmg"), { tier: i === 2 ? "strong" : "normal" }); if (R[i].hit) sparks(center(t), nP(C, 6), BB_STEEL, .8); await wait(tv(C, "gap")); }
      npcBar(t, 240, 240 - 2 * tv(C, "dmg"), 240); await wait(400); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async () => { await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });
