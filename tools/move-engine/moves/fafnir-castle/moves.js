// ═════════ Fafnir Castle roster — the moves (round 1, 2026-12-12). Numbers are stand-ins for Battle Director's own.
// Budgets (user 12-12): Reassemble HIGH (the pile's own pieces fly up into the Colossus), Grinding Quake MEDIUM, the rest standard.

// a quick dash to just in front of a hero (DashA, dust, afterimages), and back
async function dashTo(a, t, { gap = 92, ms = 440 } = {}) { sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const f = front(t, gap); await trailMove(a, f.x, f.y, ms); }
async function dashHome(a, ms = 480) { sfx("dash", .35); await goHome(a, ms, { hop: 10 }); lean(a, 0, 120).catch(() => {}); }
// a claw swipe on a hero (the Drakes): MV claw + the pixelfx claw tinted to the element, sparks of that colour
function clawHit(t, dmg, { rgb = EMBERC, tint = "", res = 1 } = {}) { const c = center(t);
  sfx("slashM", .5); sfx("blowM", .35); gfx("nox_claw", c, { h: hgt(t) * .9, filter: tint });
  if (hitHero(t, dmg, "physical", { key: "016_claw_physical", p: res })) { sparks(c, 10, rgb, .8); shake(5, 200); } }

// ═════════ Iron Colossus
def("siege", { status: "approved", who: "colossus", boss: "colossus", name: "Siege Fist", tag: "Attack · one · Physical", icon: "colossus",
  intro: "The Colossus lumbers two heavy steps toward one hero, winds its free fist back with a grind of plates, then drives it straight through them. Each step thuds and shakes the floor.",
  tune: [TGT_OPT(), T("walk", "Walk in (ms)", 760, 400, 1400), T("wind", "Wind-up (ms)", 380, 150, 800), T("shake", "Impact shake (px)", 12, 0, 30, 1), T("stop", "Hit-stop (ms)", 70, 0, 160, 10), resOpt()],
  beats: [
    { name: "Lumbers in", note: "two heavy steps", run: async (C) => { const a = MON(), t = tgtOf(C), f = front(t, 150); await trudge(a, f.x, f.y, { steps: 2, ms: tv(C, "walk") }); } },
    { name: "Winds up", note: "leans back, the fist glows", run: async (C) => { const a = MON(); sfx("machine", .25); sfx("swingA", .3);
      C.fg = holdGlow(() => apt(a, "fist"), { rgb: RUST, r: 34, a: .55, pulse: 90 }); await Promise.all([lean(a, -7, tv(C, "wind"), EASE.sine), squash(a, .95, 1.04, tv(C, "wind"))]); } },
    { name: "Siege Fist", gate: true, note: "lunge, impact rays, heavy flinch", run: async (C) => { const a = MON(), t = tgtOf(C);
      sfx("swingF", .45); await Promise.all([lean(a, 9, 110, EASE.in), slide(a, a.dx + 34, 110, a.dy, EASE.in), squash(a, 1.04, .97, 110)]); markGate(); if (C.fg) C.fg.stop();
      const c = center(t); if (landed(t, hitP(C))) { sfx("blowL", .6); sfx("crash", .25); gfx("bb_blunt", c, { h: hgt(t) * 1.25 }); impactRays(c, 12, 30, 260 * t.s, 240);
        hitHero(t, 44, "physical", { tier: "heavy" }); shake(tv(C, "shake"), 320); await hitstop(tv(C, "stop")); pebbles(feet(t), { n: 8, s: t.s }); }
      else missFx(t); await wait(260); } },
    { name: "Back", run: async (C) => { const a = MON(); lean(a, 0, 300).catch(() => {}); squash(a, 1, 1, 300).catch(() => {}); await trudgeHome(a, { ms: 700 }); await wait(150); } },
  ] });

def("stomp", { who: "colossus", boss: "colossus", name: "Seismic Stomp", tag: "Attack · Multi 3 · light Earth", icon: "colossus",
  intro: "r2 (your note): one stamp. It lifts a foot and brings it down hard with a screen shake; cracks race out to every target at once and rock bursts up under each of them together.",
  rules: "Game: Multi 3 = up to three targets; the one stamp hits whoever the action targets (the page shows the whole party).",
  tune: [T("lift", "Foot lift (px)", 24, 0, 50, 1), T("raise", "Raise (ms)", 260, 120, 600, 10), T("shake", "Stamp shake (px)", 14, 0, 30, 1), T("crack", "Cracks reach (ms)", 260, 120, 600, 10), resOpt(["all hit", "one misses"])],
  beats: [
    { name: "Raises a foot", run: async (C) => { const a = MON(); await Promise.all([liftTo(a, tv(C, "lift"), tv(C, "raise"), EASE.out), squash(a, .96, 1.05, tv(C, "raise"))]); await wait(60); } },
    { name: "Stamps", gate: true, note: "one stamp, screen shake, cracks to every target", run: async (C) => { const a = MON(), list = HEROES();
      await Promise.all([liftTo(a, 0, 90, EASE.in), squash(a, 1.08, .92, 90)]); markGate();
      thudStep(a, { vol: .6, px: 0 }); shake(tv(C, "shake"), 480); sfx("earth1", .5); sfx("earth3", .35);
      ring(feetPt(a), { rgb: EARTH, r0: 30, r1: 200 * a.s, ms: 460, sy: .3, w: 7, layer: "ground", s: 1 }); floorDust(feetPt(a), { n: 14, s: a.s });
      for (const t of list) floorCrack(feetPt(a), feet(t), { ms: tv(C, "crack") });
      squash(a, 1, 1, 200, EASE.outBack).catch(() => {});
      await wait(tv(C, "crack")); sfx("earth5", .45); shake(Math.round(tv(C, "shake") * .5), 260);
      list.forEach((t, i) => { gfx("dg_dirt", feet(t), { h: hgt(t) * .9 }); pebbles(feet(t), { n: 10, s: t.s, up: .6 });
        hitHero(t, 22, "earth", { key: null, p: tv(C, "res") === 1 && i === 1 ? 0 : 1 }); });
      await wait(900); } },
  ] });

def("quake", { status: "approved", who: "colossus", boss: "colossus", name: "Grinding Quake", tag: "Spell · all heroes · light Earth · medium budget", icon: "colossus",
  intro: "The core in its chest glows, the Colossus rises onto its toes with both arms up, then crashes down. Cracks race out to every hero, the floor heaves and grinds under all of them, and grit rains from the ceiling.",
  rules: "Fires every turn its condition holds (by design, per the dossier).",
  tune: [T("gather", "Gather (ms)", 900, 400, 1600), T("grind", "Grinding (ms)", 900, 400, 1800), T("shake", "Slam shake (px)", 16, 0, 34, 1), T("dim", "Screen dim %", 30, 0, 60, 5), T("rise", "Rise (px)", 22, 0, 50, 1), resOpt(["all hit", "one misses"])],
  beats: [
    { name: "Gathers", note: "core glows, arms up, the hall rumbles", run: async (C) => { const a = MON(), ms = tv(C, "gather");
      fdim(tv(C, "dim") / 100, ms * .6).catch(() => {}); sfx("machine", .35); sfx("earth1", .3); rumble(true, 1.5); ceilingGrit(10);
      C.core = holdGlow(() => apt(a, "core"), { rgb: GOLDEYE, r: 46, a: .75, pulse: 120 });
      const iv = every(90, () => { if (!FAST) risingLines(a, { n: 2, rgb: GOLDEYE, life: 700 }); });
      await Promise.all([lean(a, -4, ms, EASE.sine), liftTo(a, tv(C, "rise"), ms, EASE.sine), squash(a, .96, 1.06, ms, EASE.sine)]); iv.stop(); } },
    { name: "Slams the floor", gate: true, note: "huge slam, cracks race to every hero", run: async (C) => { const a = MON();
      await Promise.all([liftTo(a, 0, 120, EASE.in), lean(a, 3, 120, EASE.in), squash(a, 1.12, .86, 120, EASE.in)]); markGate();
      sfx("earth3", .6); sfx("crash", .35); sfx("collapse1", .35); rumble(false); shake(tv(C, "shake"), 620); flash("#fff", .22, 30, 200);
      gfx("dg_slam", feetPt(a), { h: hgt(a) * 1.15 }); floorDust(feetPt(a), { n: 22, s: a.s * 1.2 }); ring(feetPt(a), { rgb: EARTH, r0: 40, r1: 260 * a.s, ms: 520, sy: .3, w: 8, layer: "ground" });
      for (const t of HEROES()) floorCrack(feetPt(a), feet(t), { ms: 360, life: tv(C, "grind") + 1400, w: 4 });
      squash(a, 1, 1, 300, EASE.outBack).catch(() => {}); await wait(360); } },
    { name: "The floor grinds", note: "rock bursts under everyone, grit rains", run: async (C) => { const a = MON(), list = HEROES();
      rumble(true, 4); sfx("earth5", .5); sfx("machine", .3); ceilingGrit(40);
      list.forEach((t, i) => { gfx("dg_dirt", feet(t), { h: hgt(t) * 1.05 }); pebbles(feet(t), { n: 12, s: t.s, up: .7 });
        hitHero(t, 26, "earth", { key: null, p: tv(C, "res") === 1 && i === 2 ? 0 : 1 }); });
      const jit = list.map((t) => tween(tv(C, "grind"), EASE.lin, () => setPos(t, rndFx(-3, 3), rndFx(-1.5, 1.5))).catch(() => {}).then(() => setPos(t, 0, 0)));
      await wait(tv(C, "grind")); await Promise.all(jit); } },
    { name: "Settles", run: async (C) => { const a = MON(); rumble(false); if (C.core) C.core.stop(); fdim(0, 600).catch(() => {}); await lean(a, 0, 500, EASE.sine); await wait(250); } },
  ] });

// ═════════ Iron Scrap Pile
def("reassemble", { status: "approved", who: "scrap", boss: "scrap", name: "Reassemble", tag: "Free action · the bar is full · becomes the Iron Colossus · high budget", icon: "scrap",
  intro: "The bar is full. The pile shudders, its core lights up, and every piece of scrap lifts off the floor and tumbles in the air. Then the pieces fly into place one after another, feet first, each one landing as the matching part of the Colossus. The visor lights, it straightens up and stamps once.",
  rules: "Game: Reassemble is a free action when the Reassemble bar fills; transform_into swaps the token to the Iron Colossus, keeping the pile's HP share. The animation must play before the swap and end on the Colossus art (port note on the page).",
  tune: [T("shudder", "Shudder (ms)", 1100, 400, 2000), T("lift", "Pieces lift (ms)", 520, 200, 1200), T("hover", "Hover (ms)", 280, 0, 900), T("fly", "Assembly (ms)", 1150, 500, 2400),
    T("each", "One piece's flight (ms)", 420, 200, 900), T("tile", "Piece size (art px)", 22, 12, 40, 2), TO("order", "Order", ["feet first", "scattered"], 0), T("rise", "Lift height (art px)", 46, 0, 120, 2),
    T("shake", "Stamp shake (px)", 14, 0, 30, 1), TO("roar", "Roar on the stamp", ["off", "on"], 1)],
  beats: [
    { name: "The bar fills", note: "the pile shudders, its core lights", run: async (C) => { const p = MON(), ms = tv(C, "shudder"); const prep = raPrep(tv(C, "tile"));
      sfx("machine", .3); sfx("earth1", .25); C.core = holdGlow(() => apt(p, "core"), { rgb: GOLDEYE, r: 30, a: .45, pulse: 110 });
      const iv = every(80, () => { if (!FAST) risingLines(p, { n: 2, spread: .4, rgb: GOLDEYE, life: 800 }); });
      await tween(ms, EASE.lin, (u) => { const k = 1 + u * 2.5; setPos(p, rndFx(-k, k), rndFx(-k * .4, k * .4)); }); setPos(p, 0, 0); iv.stop();
      pebbles(feetPt(p), { n: 8, s: p.s }); sfx("collapse3", .25); await prep; } },
    { name: "Pieces lift", note: "every piece rises and tumbles", run: async (C) => { const p = MON(), col = ACT_COL();
      if (IN_GAME) col.fc = "colossus";   // the game: one token (the pile) ends posed as the Colossus, so read the Colossus points
      if (C.core) C.core.stop(); C.core = holdGlow(() => apt(col, "core"), { rgb: GOLDEYE, r: 40, a: .7, pulse: 80 });
      C.ra = raPieces(p, col, { lift: tv(C, "lift"), hover: tv(C, "hover"), fly: tv(C, "fly"), each: tv(C, "each"), order: tv(C, "order"), rise: tv(C, "rise") });
      p.el.style.opacity = 0; sfx("wind4", .35); sfx("equip", .3); sfx("machine", .25);
      await wait(tv(C, "lift") + tv(C, "hover")); } },
    { name: "Locks together", gate: true, note: "pieces fly home feet first, clinking", run: async (C) => { const col = ACT_COL(), ms = tv(C, "fly"); if (!IN_GAME) markGate();   // the game: the gate is the end (below)
      const pairs = (C.ra && C.ra.pairs) || [], snd = ["equip", "hammer", "key"]; let k = 0; const t0 = tv(C, "lift") + tv(C, "hover"), each = tv(C, "each");
      const iv = every(110, () => { if (FAST) return; sfx(snd[k++ % 3], .18 + rndFx(0, .1)); const q = pairs[Math.floor(rndFx(0, pairs.length))];
        if (q) { const B = artPt(col, q.d.tx + RA.T / 2, q.d.ty + RA.T / 2); sparks(B, 3, "255,230,170", .4); } });
      sfx("machine", .3); await wait(ms + 40); iv.stop(); } },
    { name: "The visor lights", note: "it stands, stamps once", run: async (C) => { const col = ACT_COL();
      if (IN_GAME) col.pose = "colossus";   // the pile token shows the Colossus art (cfg.poses) until the real swap
      col.el.style.opacity = 1; col.kx = .94; col.ky = 1.06; setPos(col, 0, 0); if (C.core) C.core.stop();
      flash("#fff", .3, 30, 220); glint(apt(col, "eye"), { rgb: GOLDEYE, r: 22, ms: 700 }); sfx("flash2", .35);
      await squash(col, .97, 1.04, 220, EASE.out);
      await Promise.all([liftTo(col, 14, 170, EASE.out), squash(col, .96, 1.05, 170)]); await Promise.all([liftTo(col, 0, 90, EASE.in), squash(col, 1.08, .92, 90)]);
      sfx("earth3", .55); sfx("crash", .25); if (tv(C, "roar")) sfx("monster5", .4); shake(tv(C, "shake"), 520);
      floorDust(feetPt(col), { n: 22, s: col.s * 1.2 }); ring(feetPt(col), { rgb: EARTH, r0: 40, r1: 220 * col.s, ms: 480, sy: .3, w: 7, layer: "ground" });
      clip("px_dg_celdust_front", feetPt(col), { scale: 1.1, z: 3990 }); clip("px_dg_celdust_front", feetPt(col), { scale: 1.1, flip: true, z: 3990 });
      await squash(col, 1, 1, 320, EASE.outBack); await wait(700);
      // the game: transform_into runs at the gate (it swaps the pile token for a new Colossus token on the same spot). Gate
      // here, at the end, so the swap never shows mid-assembly; hold the posed Colossus until the new token is on the board
      // (drawToken: drawn, art loaded, every client), then let the pile go invisible while it is removed.
      if (IN_GAME) { markGate(); await moveHold("drawToken", { maxMs: 6000 }); col.el.style.opacity = 0; await wait(600); } } },   // drawToken: the new token is on screen (its art loaded), not just created
  ] });

def("dormant", { who: "scrap", boss: "scrap", name: "Lie Dormant", tag: "Active · does nothing · the bar keeps filling", icon: "scrap",
  intro: "The pile does not move. A soft rising sound, a few pale lines drift up off it, and that is all. Short on purpose: it is the pile passing its turn.",
  tune: [T("lines", "Rising lines", 8, 0, 24, 1), T("hold", "Length (ms)", 900, 400, 1800)],
  beats: [
    { name: "Something shifts", gate: true, run: async (C) => { const p = MON(); markGate(); sfx("up", .35);   // r2 (your note): no Machine, just an up sound
      risingLines(p, { n: tv(C, "lines"), spread: .4, rgb: GOLDEYE, life: 1000 }); pebbles(apt(p, "top"), { n: 3, s: p.s * .6, up: .15 });
      await squash(p, 1.01, .985, 200, EASE.sine); await squash(p, 1, 1, 260, EASE.sine); await wait(tv(C, "hold")); } },
  ] });

// ═════════ Dire Orc
def("skull", { status: "approved", who: "orc", boss: "orc", name: "Skull Splitter", tag: "Attack · one · heavy Physical · Pierce", icon: "orc",
  intro: "The orc charges in, leaps with its axe high over its head and comes down in one vertical chop.",
  tune: [TGT_OPT(), T("leap", "Leap height (px)", 90, 30, 160, 5), T("hang", "Hang at the top (ms)", 120, 0, 300, 10), T("shake", "Chop shake (px)", 12, 0, 28, 1), T("stop", "Hit-stop (ms)", 80, 0, 160, 10), resOpt()],
  beats: [
    { name: "Charges", run: async (C) => { await dashTo(MON(), tgtOf(C), { gap: 96, ms: 420 }); } },
    { name: "Leaps", note: "axe overhead", run: async (C) => { const a = MON(); sfx("jump", .35); sfx("swingB", .3);
      await Promise.all([liftTo(a, tv(C, "leap"), 260, EASE.outCubic), lean(a, -12, 260)]); await wait(tv(C, "hang")); } },
    { name: "Splits", gate: true, note: "vertical chop", run: async (C) => { const a = MON(), t = tgtOf(C);
      sfx("swingF", .45); await Promise.all([liftTo(a, 0, 110, EASE.in), lean(a, 16, 110, EASE.in)]); markGate();
      const c = center(t); slashSheet({ x: c.x + 6, y: c.y }, Math.PI / 2 + .12, { L: hgt(t) * .75, w: 30, ms: 280 });
      if (landed(t, hitP(C))) { sfx("slashL", .55); sfx("blowL", .45); sfx("crit", .25); gfx("bb_crit", c, { h: hgt(t) * 1.2 });
        hitHero(t, 72, "physical", { key: "006_slash_physical", tier: "heavy" }); shake(tv(C, "shake"), 300); await hitstop(tv(C, "stop")); pebbles(feet(t), { n: 8, s: t.s }); }
      else missFx(t); thudStep(a, { vol: .35, px: 2 }); await wait(280); } },
    { name: "Back", run: async () => { await dashHome(MON()); await wait(150); } },
  ] });

def("cleaver", { status: "approved", who: "orc", boss: "orc", name: "Cleaver", tag: "Attack · one · Physical", icon: "orc",
  intro: "A quick charge and a wide sideways hack with the axe.",
  tune: [TGT_OPT(), T("wind", "Wind-up (ms)", 200, 80, 400), T("shake", "Hit shake (px)", 7, 0, 20, 1), resOpt()],
  beats: [
    { name: "Charges", run: async (C) => { await dashTo(MON(), tgtOf(C), { gap: 92, ms: 400 }); } },
    { name: "Hack", gate: true, run: async (C) => { const a = MON(), t = tgtOf(C); sfx("swingA", .35); await lean(a, -7, tv(C, "wind"), EASE.sine);
      sfx("swingB", .45); await lean(a, 9, 100, EASE.in); markGate(); const c = center(t);
      slashSheet(c, .22, { L: wid(t) * 1.2 + 60, w: 24, ms: 260 });
      if (landed(t, hitP(C))) { sfx("slashM", .55); gfx("bb_slash", c, { h: hgt(t) }); hitHero(t, 52, "physical", { key: "001_hit_physical" }); sparks(c, 8, "255,235,210", .7); shake(tv(C, "shake"), 240); }
      else missFx(t); await wait(300); } },
    { name: "Back", run: async () => { await dashHome(MON()); await wait(150); } },
  ] });

def("howl", { who: "orc", boss: "orc", name: "War Howl", tag: "Active · all heroes · light Air · Shaken", icon: "orc",
  intro: "The orc rears back and bellows. Rings of air roll out of its mouth across the whole party; everyone it reaches is buffeted and shaken.",
  tune: [T("breath", "Draw breath (ms)", 420, 200, 900), T("rings", "Air rings", 3, 1, 6, 1), T("shake", "Howl shake (px)", 8, 0, 20, 1), resOpt(["all hit", "one resists"])],
  beats: [
    { name: "Draws breath", run: async (C) => { const a = MON(); sfx("growl", .25); await Promise.all([lean(a, -6, tv(C, "breath"), EASE.sine), squash(a, .96, 1.05, tv(C, "breath"))]); } },
    { name: "Howls", gate: true, note: "air rings roll over the party", run: async (C) => { const a = MON(), m = apt(a, "mouth"); markGate();
      await Promise.all([lean(a, 7, 120, EASE.out), squash(a, 1.04, .97, 120)]);
      sfx("wind7", .5); clip("037_shout", m, { scale: a.s * .35, z: 4000, opacity: .8 }); shake(tv(C, "shake"), 520);
      for (let i = 0; i < tv(C, "rings"); i++) wait(i * 140).then(() => { if (!FAST) waveRing(m, { r1: 1000, ms: 700 }); }).catch(() => {});
      const list = HEROES(); for (const [i, t] of list.entries()) { await wait(i ? 60 : 280);
        if (hitHero(t, 20, "air", { key: "091_wind_one_1", scale: .6, p: tv(C, "res") === 1 && i === 2 ? 0 : 1 })) { statusBeat(t, "054_powerdown_1"); statusTag(t, "Shaken", "255,200,120"); } }
      sfx("down2", .3); await wait(600); } },
    { name: "Settles", run: async () => { const a = MON(); await Promise.all([lean(a, 0, 360, EASE.sine), squash(a, 1, 1, 360)]); await wait(150); } },
  ] });

// ═════════ Dragon Guard
def("saber", { status: "approved", who: "guard", boss: "guard", name: "Saber", tag: "Attack · one · heavy Physical", icon: "guard",
  intro: "The guard dashes in, a glint runs along its great saber, and it cuts down diagonally through one hero.",
  tune: [TGT_OPT(), T("wind", "Draw back (ms)", 300, 120, 600), T("shake", "Cut shake (px)", 9, 0, 22, 1), T("stop", "Hit-stop (ms)", 60, 0, 160, 10), resOpt()],
  beats: [
    { name: "Dashes in", run: async (C) => { await dashTo(MON(), tgtOf(C), { gap: 100, ms: 420 }); } },
    { name: "Draws back", note: "a glint on the blade", run: async (C) => { const a = MON(); sfx("swingA", .3); glint(apt(a, "blade"), { rgb: "220,235,255", r: 18, ms: 420 });
      await lean(a, -8, tv(C, "wind"), EASE.sine); } },
    { name: "Cuts", gate: true, run: async (C) => { const a = MON(), t = tgtOf(C); sfx("swingF", .45); await lean(a, 10, 100, EASE.in); markGate();
      const c = center(t); slashSheet(c, .95, { L: hgt(t) * .9, w: 30, ms: 300 });
      if (landed(t, hitP(C))) { sfx("sword4", .5); sfx("slashL", .45); hitHero(t, 58, "physical", { key: "006_slash_physical", tier: "heavy" }); sparks(c, 12, "235,245,255", .9); shake(tv(C, "shake"), 280); await hitstop(tv(C, "stop")); }
      else missFx(t); await wait(300); } },
    { name: "Back", run: async () => { await dashHome(MON()); await wait(150); } },
  ] });

def("sweep", { status: "approved", who: "guard", boss: "guard", name: "Halberd Sweep", tag: "Active · up to two · Physical · Slow", icon: "guard",
  intro: "The guard steps in between two heroes and spins, its blade sweeping a full circle through both. Each one hit is slowed.",
  rules: "The guard's art holds a great saber, not a halberd: the sweep is drawn with the saber.",
  tune: [T("count", "Targets", 2, 1, 2, 1), T("spin", "Spin (ms)", 420, 250, 800), T("shake", "Hit shake (px)", 7, 0, 20, 1), resOpt(["both hit", "second one misses"])],
  beats: [
    { name: "Steps in", run: async (C) => { const a = MON(), list = nOf(C, tv(C, "count")); const p = list.map((t) => front(t, 110));
      const x = Math.min(...p.map((q) => q.x)), y = p.reduce((s, q) => s + q.y, 0) / p.length; sfx("dash", .45); dustBurst(feet(a), { n: 8, s: a.s * .8 }); await trailMove(a, x, y, 420); } },
    { name: "Sweeps", gate: true, note: "a full spin through both", run: async (C) => { const a = MON(), list = nOf(C, tv(C, "count")), ms = tv(C, "spin"); const base = a.baseFlip;
      sfx("swingB", .45); sfx("wind4", .3); gfx("bb_spin", { x: OX(a) + 40, y: OY(a) - hgt(a) * .3 }, { h: hgt(a) * 1.4 }); markGate();
      const sp = tween(ms, EASE.out, (u) => { let k = Math.cos(u * Math.PI * 2); if (Math.abs(k) < .1) k = .1 * Math.sign(k || 1); a.flip = base * k; setPos(a, a.dx, a.dy); }).then(() => { a.flip = base; setPos(a, a.dx, a.dy); });
      for (const [i, t] of list.entries()) { await wait(i ? ms * .25 : ms * .3); const c = center(t);
        slashSheet(c, i ? -.15 : .15, { L: wid(t) + 70, w: 22, ms: 240 }); sfx("slashM", .5);
        if (hitHero(t, 36, "physical", { p: tv(C, "res") === 1 && i === 1 ? 0 : 1 })) { shake(tv(C, "shake"), 220); statusBeat(t, "055_powerdown_2"); statusTag(t, "Slow", "150,190,255"); sfx("down1", .3); } }
      await sp; await wait(400); } },
    { name: "Back", run: async () => { await dashHome(MON()); await wait(150); } },
  ] });

def("fbreath", { status: "approved", who: "guard", boss: "guard", name: "Flame Breath", tag: "Spell · all heroes · heavy Fire", icon: "guard",
  intro: "Embers gather at the guard's jaws as it draws breath, then a cone of fire sweeps across the whole party from the top of the line to the bottom.",
  tune: [T("charge", "Draw breath (ms)", 700, 300, 1400), T("sweep", "Sweep (ms)", 900, 400, 1600), T("blen", "Breath length %", 110, 60, 180, 5), T("bwid", "Breath width %", 110, 60, 200, 5), T("dim", "Screen dim %", 20, 0, 50, 5), resOpt(["all hit", "one misses"])],
  beats: [
    { name: "Draws breath", note: "embers drawn into the jaws", run: async (C) => { const a = MON(), ms = tv(C, "charge"); fdim(tv(C, "dim") / 100, ms * .6).catch(() => {});
      sfx("fire1", .3); sfx("wind4", .3); await lean(a, -6, 120); const m = apt(a, "mouth");
      for (let k = 0; k < 12; k++) homing("hit", { x: m.x + rndFx(-120, 60), y: m.y + rndFx(-90, 90) }, m, EMBERC, { ms: ms * .7, arc: 40, r: 3 });
      C.mg = holdGlow(() => apt(a, "mouth"), { rgb: FIREC, r: 26, a: .7, pulse: 70 }); await wait(ms - 120); } },
    { name: "Breathes fire", gate: true, note: "the cone sweeps the party", run: async (C) => { const a = MON(); await lean(a, 4, 140, EASE.out); const m = apt(a, "mouth"), list = HEROES().slice().sort((p, q) => feet(p).y - feet(q).y);   // top of the line to the bottom (the game hands targets in its own order)
      const pts = list.map((t) => center(t)), far = pts.reduce((x, y) => (Math.hypot(y.x - m.x, y.y - m.y) > Math.hypot(x.x - m.x, x.y - m.y) ? y : x));
      const len = (Math.hypot(far.x - m.x, far.y - m.y) + 120) * tv(C, "blen") / 100, SY = tv(C, "bwid") / 100;
      const ang = (p) => Math.atan2(p.y - m.y, p.x - m.x) * 180 / Math.PI, a0 = ang(pts[0]) - 6, a1 = ang(pts[pts.length - 1]) + 6;
      sfx("fire2", .55); sfx("wind7", .4); rumble(true, 1.5); markGate();
      const B = { a: a0 }, f = gfx("dg_breath", m, { len, rot: a0, loop: true, sy: SY, steer: B });
      const put = () => { for (const v of f.els) v.style.transform = `rotate(${B.a}deg) scaleY(${SY})`; };
      const sw = tween(tv(C, "sweep"), EASE.sine, (u) => { B.a = lerp(a0, a1, u); put(); }).catch(() => {});
      for (const [i, t] of list.entries()) { await wait(i ? tv(C, "sweep") / list.length : 140); sfx("hitfire", .4);
        if (hitHero(t, 40, "fire", { key: "003_hit_fire", p: tv(C, "res") === 1 && i === 1 ? 0 : 1 })) bloom(center(t), 70 * t.s); }
      await sw; await f.stop(380); rumble(false); if (C.mg) C.mg.stop(); await wait(300); } },
    { name: "Smoke clears", run: async () => { const a = MON(); fdim(0, 500).catch(() => {}); await lean(a, 0, 400, EASE.sine); await wait(200); } },
  ] });

// ═════════ Flame Drake (Fafnir's summon)
def("fclaw", { status: "approved", who: "flame", boss: "flame", name: "Dragon Claw", tag: "Attack · one · Physical", icon: "flame",
  intro: "The drake bounds in low and rakes one hero with its claws, trailing embers.",
  tune: [TGT_OPT(), T("dash", "Bound in (ms)", 420, 250, 800), resOpt()],
  beats: [
    { name: "Bounds in", run: async (C) => { await dashTo(MON(), tgtOf(C), { gap: 110, ms: tv(C, "dash") }); } },
    { name: "Rakes", gate: true, run: async (C) => { const a = MON(), t = tgtOf(C); sfx("swingA", .35); await lean(a, -6, 160); await lean(a, 8, 90, EASE.in); markGate();
      clawHit(t, 20, { rgb: EMBERC, tint: "sepia(1) saturate(5) hue-rotate(-20deg) brightness(1.1)", res: hitP(C) }); for (let k = 0; k < 6; k++) ember("hit", center(t).x + rndFx(-30, 30), center(t).y + rndFx(-40, 30), EMBERC, { life: 700 });
      await wait(320); } },
    { name: "Back", run: async () => { await dashHome(MON()); await wait(150); } },
  ] });

def("immolate", { status: "approved", who: "flame", boss: "flame", name: "Immolate", tag: "Active · one · Fire · Burn", icon: "flame",
  intro: "The drake rears back with fire building in its jaws, spits a fireball that arcs onto one hero, and a pillar of fire bursts up around them. They are left burning.",
  tune: [TGT_OPT(), T("charge", "Charge (ms)", 520, 200, 1000), T("flight", "Fireball flight (ms)", 420, 200, 800), T("arc", "Arc height (px)", 90, 0, 200, 5), resOpt()],
  beats: [
    { name: "Fire builds", run: async (C) => { const a = MON(); sfx("fire1", .35); C.mg = holdGlow(() => apt(a, "mouth"), { rgb: FIREC, r: 30, a: .8, pulse: 60 }); await lean(a, -7, tv(C, "charge"), EASE.sine); } },
    { name: "Spits", note: "a fireball on an arc", run: async (C) => { const a = MON(), t = tgtOf(C); await lean(a, 6, 100, EASE.in); sfx("fire2", .45); if (C.mg) C.mg.stop();
      await fly(apt(a, "mouth"), center(t), { ms: tv(C, "flight"), arc: tv(C, "arc"), draw: (c) => { glow(c, 0, 0, 26, FIREC, .9); glow(c, 0, 0, 10, "255,240,200", 1); },
        trail: (x, y) => { if (Math.random() < .8) ember("field", x, y, EMBERC, { life: 500, r: rndFx(2, 4) }); } }); } },
    { name: "Pillar of fire", gate: true, note: "Burn", run: async (C) => { const t = tgtOf(C); markGate(); sfx("fire3", .55); sfx("hitfire", .4);
      if (landed(t, hitP(C))) { gfx("fire_pillar", feet(t), { h: hgt(t) * 1.6 }); hitHero(t, 25, "fire", { key: "003_hit_fire" }); bloom(center(t), 80 * t.s);
        await wait(500); sfx("burn", .45); statusTag(t, "Burn", "255,150,80"); for (let k = 0; k < 10; k++) ember("hit", OX(t) + rndFx(-30, 30), OY(t) - rndFx(10, hgt(t)), EMBERC, { life: 1000 }); }
      else missFx(t); await wait(600); } },
    { name: "Settles", run: async () => { await lean(MON(), 0, 360, EASE.sine); await wait(150); } },
  ] });

// ═════════ Lightning Drake (Fafnir's summon)
def("vclaw", { who: "volt", boss: "volt", name: "Dragon Claw", tag: "Attack · one · Physical", icon: "volt",
  intro: "The drake slithers in fast and rakes one hero, static crackling off its claws.",
  tune: [TGT_OPT(), T("dash", "Slither in (ms)", 400, 250, 800), resOpt()],
  beats: [
    { name: "Slithers in", run: async (C) => { await dashTo(MON(), tgtOf(C), { gap: 100, ms: tv(C, "dash") }); } },
    { name: "Rakes", gate: true, run: async (C) => { const a = MON(), t = tgtOf(C); sfx("swingA", .35); await lean(a, -6, 150); await lean(a, 8, 90, EASE.in); markGate();
      clawHit(t, 20, { rgb: BOLTC, tint: "hue-rotate(180deg) saturate(1.4) brightness(1.15)", res: hitP(C) }); const c = center(t);
      boltArc({ x: c.x - 30, y: c.y - 30 }, { x: c.x + 30, y: c.y + 20 }, { life: 160, w: 2 }); sfx("hitbolt", .25); await wait(320); } },
    { name: "Back", run: async () => { await dashHome(MON()); await wait(150); } },
  ] });

def("arcvolt", { status: "approved", who: "volt", boss: "volt", name: "Arc Volt", tag: "Spell · one · Bolt · Paralyzed", icon: "volt",
  intro: "A ball of static gathers at the drake's mouth, then a jagged arc of lightning snaps across to one hero in three quick flickers. They are left paralyzed.",
  tune: [TGT_OPT(), T("charge", "Charge (ms)", 700, 300, 1400), T("flick", "Flickers", 3, 1, 6, 1), T("gap", "Flicker gap (ms)", 70, 30, 160, 5), resOpt()],
  beats: [
    { name: "Static gathers", run: async (C) => { const a = MON(), m = apt(a, "mouth"); sfx("paralyze", .25); sfx("thunder3", .2);
      C.ball = gfx("bolt_static_ball", { x: m.x, y: m.y + 20 }, { h: 70, loop: true }); await lean(a, -5, tv(C, "charge"), EASE.sine); } },
    { name: "Arc Volt", gate: true, note: "Paralyzed", run: async (C) => { const a = MON(), t = tgtOf(C), m = apt(a, "mouth"); await lean(a, 5, 90, EASE.in); markGate();
      sfx("thunder7", .5); flash("#cfe8ff", .25, 20, 140); const hit = landed(t, hitP(C)); const q = hit ? center(t) : { x: center(t).x + 60, y: center(t).y - 80 };
      for (let i = 0; i < tv(C, "flick"); i++) { boltArc(m, q, { life: 150, w: 3.5 }); await wait(tv(C, "gap")); }
      if (C.ball) C.ball.stop(200);
      if (hit) { sfx("hitbolt", .5); gfx("bolt_static_burst", feet(t), { h: hgt(t) * 1.1 }); hitHero(t, 40, "bolt", { key: "005_hit_thunder" });
        await wait(300); clip("064_paralyze", center(t), { scale: t.s * .8, z: 4000 }); sfx("paralyze", .4); statusTag(t, "Paralyzed", "255,240,120"); }
      else missFx(t); await wait(700); } },
    { name: "Settles", run: async () => { await lean(MON(), 0, 360, EASE.sine); await wait(150); } },
  ] });

// ═════════ Roo
def("stare", { status: "approved", who: "roo", boss: "roo", name: "Empty Stare", tag: "Spell · one · Frightened", icon: "roo",
  intro: "The light goes down. The lantern at the tip of Roo's hood turns toward one hero and holds there, a pale wash of light on them, unblinking. They shiver and are Frightened. No damage.",
  tune: [TGT_OPT(), T("turn", "Lantern turns (ms)", 900, 400, 1800), T("hold", "Unblinking hold (ms)", 1100, 400, 2400), T("dim", "Screen dim %", 45, 0, 70, 5), resOpt(["lands", "resisted"])],
  beats: [
    { name: "The lantern turns", run: async (C) => { const a = MON(), ms = tv(C, "turn"); fdim(tv(C, "dim") / 100, ms).catch(() => {}); vignette(.6, ms).catch(() => {});
      sfx("stare", .55); C.lamp = holdGlow(() => apt(a, "lantern"), { rgb: PALE, r: 30, a: .85, pulse: 400 }); await lean(a, 4, ms, EASE.sine); } },
    { name: "Does not blink", gate: true, note: "a pale wash on the hero, Frightened", run: async (C) => { const a = MON(), t = tgtOf(C), ms = tv(C, "hold"); markGate();
      const L = apt(a, "lantern"); sfx("darkness3", .3);
      addP("hit", { x: L.x, y: L.y, life: ms, draw: (c, q, u) => { const al = Math.min(1, u * 4, (1 - u) * 3) * .22, h = head(t), f = feet(t);
        const g = c.createLinearGradient(q.x, q.y, h.x, h.y); g.addColorStop(0, `rgba(${PALE},${al * 1.6})`); g.addColorStop(1, `rgba(${PALE},${al * .5})`);
        c.fillStyle = g; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(h.x - 10, h.y - 20); c.lineTo(f.x - 22, f.y); c.lineTo(f.x + 22, f.y); c.closePath(); c.fill(); } });
      if (landed(t, hitP(C))) { const f0 = t.media.style.filter; t.media.style.filter = "saturate(.4) brightness(1.15) hue-rotate(190deg)";
        await tween(ms * .7, EASE.lin, (u) => setPos(t, rndFx(-2.5, 2.5) * (1 - u * .5), t.dy)).catch(() => {}); setPos(t, 0, 0);
        statusBeat(t, "055_powerdown_2"); sfx("down2", .35); statusTag(t, "Frightened", "190,170,255"); t.media.style.filter = f0; await wait(ms * .3); }
      else { await wait(ms * .6); statusTag(t, "Resisted", "220,220,220"); await wait(ms * .4); } } },
    { name: "Looks away", run: async (C) => { if (C.lamp) C.lamp.stop(); fdim(0, 600).catch(() => {}); vignette(0, 600).catch(() => {}); await lean(MON(), 0, 500, EASE.sine); await wait(200); } },
  ] });

// ═════════ ⭐️ Fafnir
def("roar", { status: "approved", who: "fafnir", boss: "fafnir", name: "Spellbreaker Roar", tag: "Spell · all heroes · removes magical buffs", icon: "fafnir",
  intro: "Fafnir rears and roars. Shock rings tear out across the party and every hero's magical buff (shown here as a faint violet shell) shatters into shards. No damage.",
  rules: "Her other nine moves already ship with animations; this was the one left.",
  tune: [T("rear", "Rear back (ms)", 600, 300, 1100), T("rings", "Shock rings", 4, 1, 7, 1), T("shake", "Roar shake (px)", 14, 0, 30, 1), T("chroma", "Colour split (px)", 6, 0, 14, 1), TO("buffed", "Heroes with buffs", ["all four", "two of them"], 0)],
  beats: [
    { name: "Rears", note: "the party's buffs shimmer", run: async (C) => { const a = MON(), list = HEROES().filter((_, i) => tv(C, "buffed") === 0 || i % 2 === 0);
      C.shells = list.map((t) => ({ t, g: holdGlow(() => center(t), { rgb: ARCANE, r: hgt(t) * .55, a: .32, pulse: 300 }) }));
      sfx("growl", .35); await Promise.all([lean(a, -5, tv(C, "rear"), EASE.sine), squash(a, .97, 1.04, tv(C, "rear"))]); } },
    { name: "Roars", gate: true, note: "rings tear the buffs apart", run: async (C) => { const a = MON(), m = apt(a, "mouth"); await Promise.all([lean(a, 4, 140), squash(a, 1.04, .97, 140)]); markGate();
      sfx("monster5", .6); sfx("wind7", .45); clip("037_shout", m, { scale: a.s * .55, z: 4000, opacity: .8 }); shake(tv(C, "shake"), 800); chroma(tv(C, "chroma"), 500).catch(() => {});
      for (let i = 0; i < tv(C, "rings"); i++) wait(i * 130).then(() => { if (!FAST) waveRing(m, { rgb: "230,215,255", r1: 1300, ms: 760, w: 7 }); }).catch(() => {});
      await wait(320); sfx("dispel", .5);
      for (const s of C.shells || []) { const c = center(s.t); s.g.stop(); shards("hit", c, ARCANE, 22, 1); glint(c, { rgb: ARCANE, r: 30, ms: 360 }); sfx("brk", .25); statusTag(s.t, "Dispelled", "200,180,255"); await wait(90); }
      await wait(700); } },
    { name: "Settles", run: async () => { const a = MON(); await Promise.all([lean(a, 0, 500, EASE.sine), squash(a, 1, 1, 500)]); await wait(200); } },
  ] });
