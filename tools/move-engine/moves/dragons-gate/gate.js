// ═════════ Dragon's Gate — the moves (round 7: approvals carried, breath grow-in, no Crash sfx in Gate Crash; r6 = r5 notes; r5 = smog breath, Crash impact without freeze; r4 = Turn added; r3 = Petrifying Breath replaces Kiln Breath). Budget: Gate Crash HIGH (new sprite pose), Kiln Breath MEDIUM, the rest LOW.
// Every move: one side, one look. Numbers on the page are stand-ins for Battle Director's own.
const growl = (C, v = .3) => { if (tv(C, "growl")) sfx("growl", v); };
// How far out a move aims when nobody stands in Front (a Breath or a Crash fired after everyone crossed): about the
// middle of a Front line, in board px from the Gate.
const EMPTY_REACH = 420;
const nTargets = (C, list) => list.slice(0, Math.max(1, tv(C, "count") || list.length));

// ── Turn · self, uses the Gate's turn (standard). r4, user 12-10: replaces the round-4/every-3 About-Face clock.
// The slab swings 180° on its hinge like a revolving door. In-between art: three ChatGPT frames (approved workflow) from
// the face and back looks: face 60° away, edge-on, back turning in. Each client sees it from its own side.
const TURN_FRAMES = ["gate_turn1", "gate_turn2", "gate_turn3"];
def("turn", { status: "approved", name: "Turn", boss: "both", tag: "Self · uses its turn · Front and Behind swap", icon: "i_turn", side: "pick",
  intro: "The Gate braces in its frame, then the whole slab swings round on its hinge like a revolving door and slams back into place facing the other way. Front and Behind swap; nobody moves. Anyone held by Iron Grasp is let go.",
  rules: "AI (not in the game yet): only on its face turn, never in rounds 1-2, never the round Gate Crash goes off. Chance since the last turn: 0% the round after, then 35%, 65%, 100% from the 4th round. If nobody is in Front it turns instead of Settling. From 65% on the shiver plays at round start (restless).",
  tune: [TO("where", "Seen from", ["Front (the face leaves)", "Behind (the back leaves)"], 0), T("brace", "Brace (ms)", 650, 300, 1200, 10), T("frame", "Each in-between (ms)", 120, 60, 260, 10),
    T("smear", "Smear blur (px)", 2.5, 0, 6, .25), T("shake", "Slam shake (px)", 22, 0, 40, 1), TO("held", "Someone in Iron Grasp", ["no", "yes: the chain snaps"], 0)],
  view: (C) => (tv(C, "where") === 0 ? "front" : "behind"),
  beats: [
    { name: "Braces", note: "grinding, grit from the top, it leans back on the hinge", run: async (C) => { const g = gateOn(), ms = tv(C, "brace");
      sfx("quake", .4); sfx("earth1", .3); rumble(true, 2.5); sift(g, 20, { k: DG.view === "front" ? "top" : "btop" });
      if (IN_GAME) { C.from = FRONT_DIR < 0 ? "left" : "right"; DG.forceFront = C.from; }   // game: hold the facing while it swings (the rules flip it after the gate)
      if (tv(C, "held") === 1 && DG.view === "front") { const t = frontHeroes()[0]; if (t) { C.held = t; C.chain = chain(gpt(gateF(), "claw"), () => center(t), { ms: 1, life: 99999 }); } }   // Grasp holds a Front hero: off screen from Behind
      await lean(g, DG.view === "front" ? 2.4 : -2.4, ms, EASE.sine); await wait(80); } },
    { name: "Swings round", gate: true, note: "three in-between frames, smeared, dust off the base", run: async (C) => { const front = DG.view === "front", g = front ? gateF() : gateB(), fms = tv(C, "frame"), sm = tv(C, "smear");
      markGate(); sfx("swingb", .55); sfx("wind7", .45); sfx("earth5", .35); speedLines(true, { angle: front ? 0 : 180, alpha: .35, n: 22 });
      if (C.chain) { C.chain.stop(); sfx("crack", .4); shards("hit", center(C.held), IRON, 14, .7); } else if (tv(C, "held") === 1) sfx("crack", .3);
      const dust = dustStream(g, front ? 1 : -1, 16, { s: 1.15 });
      await squash(g, .7, 1, 110, EASE.in); g.media.style.filter = sm ? `blur(${sm}px)` : "";
      const seq = front ? TURN_FRAMES : [...TURN_FRAMES].reverse();
      for (const k of seq) { turnFrame(g, k, sm); squash(g, 1, 1, fms * .6, EASE.out).catch(() => {}); camNudge((front ? 1 : -1) * 18, 1, fms, EASE.sine).catch(() => {}); await wait(fms); }
      // the other look arrives: hide this one, show the other on this side, squeezed in from the swing
      turnFrame(null); g.media.style.filter = ""; DG.turned = true;
      // the game: the stage shows the other look once the facing flips (same stand-in); the page swaps in the turned actor
      if (IN_GAME) DG.forceFront = C.from === "left" ? "right" : "left"; else showView(DG.view);
      const n = IN_GAME ? g : front ? ACT.gateBT : ACT.gateFT;
      n.kx = .72; setPos(n, 0, 0); dust.stop(); speedLines(false);
      await squash(n, 1.06, 1, 120, EASE.out); } },
    { name: "Slams into place", note: "the new look locks in; shake, dust ring", run: async (C) => { const n = IN_GAME ? gateOn() : DG.view === "front" ? ACT.gateBT : ACT.gateFT;
      sfx("earth3", .55); shake(tv(C, "shake"), 420); rumble(false); celDust(n, 1, { n: 2, s: 1.3, span: [-200, 200] }); celDust(n, -1, { n: 2, s: 1.3, span: [-200, 200] });
      await squash(n, 1, 1, 260, EASE.outBack); camNudge(0, 1, 500, EASE.sine).catch(() => {}); await lean(gateF(), 0, 1); await lean(gateB(), 0, 1); await wait(600); } },
  ] });

// ── Gate Fang · Front, one creature, Physical (low)
def("fang", { status: "approved", name: "Gate Fang", boss: "face", tag: "Front · one · Physical", icon: "i_fang", side: "front",
  intro: "The dragon rears back in its breach, then snaps its jaws down on one hero in Front. The wall stays put; only the head and shoulders lunge.",
  tune: [T("rear", "Rear back (ms)", 420, 200, 900), T("lunge", "Lunge distance (px)", 46, 0, 120, 2), T("shake", "Bite shake (px)", 7, 0, 20, 1), TO("res", "Result", ["hit", "miss"], 0)],
  beats: [
    { name: "Rear back", run: async (C) => { const g = gateF(); sfx("swingb", .3); await lean(g, 2.2, tv(C, "rear"), EASE.sine); await wait(90); } },
    { name: "Snap", gate: true, run: async (C) => { const g = gateF(), t = frontHeroes()[0]; const L = tv(C, "lunge");
      sfx("swingf", .45); await Promise.all([lean(g, -2.4, 130, EASE.in), slide(g, FRONT_DIR * L, 130, g.dy, EASE.in)]);
      markGate(); const c = center(t); fangSnap(c, t.s * 1.1); sfx("bite", .55); sfx("blow3", .5);
      if (hitHero(t, 118, "physical", { p: tv(C, "res") === 0 ? 1 : 0, tier: "heavy" })) { sparks(c, 10, "255,240,220", .7); shake(tv(C, "shake"), 260); }
      await wait(240); } },
    { name: "Settle back", run: async () => { const g = gateF(); await Promise.all([lean(g, 0, 520, EASE.sine), slide(g, 0, 520, 0, EASE.sine)]); await wait(200); } },
  ] });

// ── Petrifying Breath · Front, up to three, Earth, Petrify on a hit (medium). r3: replaces Kiln Breath (fire).
def("breath", { name: "Petrifying Breath", boss: "face", tag: "Front · up to 3 · Earth · Petrify", icon: "i_breath", side: "front",
  intro: "Grit pours out of the wall's cracks, the dragon draws breath, then a heavy cloud of green smog rolls across the whole Front formation and on past it, reaching up to three heroes one after another. Everyone it hits turns to stone (Petrify).",
  tune: [T("count", "Targets", 3, 1, 3, 1), T("charge", "Draw breath (ms)", 1100, 500, 2000), T("pour", "Smog pour (ms)", 1400, 800, 2400), T("sweep", "Gap between targets (ms)", 220, 80, 500), T("blen", "Breath length %", 185, 80, 300, 5), T("bwid", "Breath width %", 130, 60, 220, 5), T("grow", "Breath grow-in (ms)", 450, 0, 1200, 10),
    T("glow", "Crack glow %", 70, 0, 100, 5), T("dim", "Screen dim %", 30, 0, 60, 5), T("push", "Camera push-in %", 5, 0, 12, 1), TO("growl", "Growl on the inhale", ["off", "on"], 1), TO("res", "Result", ["all hit", "first one misses"], 0)],
  beats: [
    { name: "Draws breath", note: "green haze seeps from the cracks and is drawn into the jaws", run: async (C) => { const g = gateF(), ms = tv(C, "charge");
      fdim(tv(C, "dim") / 100, ms * .6).catch(() => {}); sfx("earth1", .3); sfx("wind4", .35); growl(C, .22); sift(g, 24, { k: "breach", spread: 300 });
      heat(g, tv(C, "glow") / 100, ms * .8, SMOG_GLOW).catch(() => {}); lean(g, 2.6, ms * .8, EASE.sine).catch(() => {}); camNudge(-40, 1 + tv(C, "push") / 100, ms).catch(() => {});
      const m = gptAt(g, "maw", 2.6);   // where the mouth ends up after the inhale lean const iv = setInterval(() => { if (FAST) return; const b = gpt(g, "breach"); ember("field", b.x + rndFx(-300, 260), b.y + rndFx(-200, 380), SMOG, { life: 1400 }); }, 40); TIMERS.push(iv);
      for (let k = 0; k < 10; k++) { homing("hit", { x: m.x + rndFx(-160, 160), y: m.y + rndFx(-120, 120) }, m, SMOG, { ms: ms * .6, arc: 40, r: 3 }); }
      addP("hit", { x: m.x, y: m.y, life: ms + 200, draw: (c, p, u) => { const q = gpt(g, "maw"); glow(c, q.x, q.y, 30 + 70 * u, SMOG_GLOW, .2 + .5 * u); } });
      await wait(ms); } },
    { name: "Smog pours out", gate: true, run: async (C) => { const g = gateF(), list = nTargets(C, frontHeroes()); await lean(g, -1.6, 160, EASE.out); const m = gpt(g, "maw");
      // the points the cone sweeps over; nobody in Front (everyone crossed): it still pours out over the empty Front
      const pts = list.length ? list.map((t) => center(t)) : [{ x: m.x + FRONT_DIR * EMPTY_REACH, y: m.y + 240 }];
      const dist = (p) => Math.hypot(p.x - m.x, p.y - m.y);
      const far = pts.reduce((a, b) => (dist(b) > dist(a) ? b : a));
      const aim = (p) => Math.atan2(p.y - m.y, (m.x - p.x) * MIR()) * 180 / Math.PI;   // flipped clip: angle measured toward the Front (page: left)
      sfx("wind7", .55); sfx("earth5", .4); rumble(true, 2.5);
      const len = dist(far) + 120;   // reach the far hero...
      const L2 = len * tv(C, "blen") / 100, SY = tv(C, "bwid") / 100;   // ...then on past the formation
      const a0 = aim(pts[0]), a1 = aim(pts[pts.length - 1]);
      const gms = tv(C, "grow"), B = { a: a0, gr: gms ? .3 : 1, op: gms ? 0 : 1 };   // r7: the cloud grows out of the jaws instead of snapping in (game: steers the clip)
      const fire = gfx("dg_smogbreath", m, { len: L2, flip: MIR() > 0, rot: a0, loop: true, sy: SY, z: 300, steer: B });   // r6: under the party (heroes sit at z = their y, 335+)
      // the cone sweeps from the first target to the last
      const els = fire.els || [];
      const put = () => { for (const v of els) v.style.transform = `scaleX(-1) rotate(${B.a}deg) scale(${B.gr}) scaleY(${SY})`; };
      if (gms) { for (const v of els) v.style.opacity = 0; put(); tween(gms, EASE.outCubic, (u) => { B.gr = .3 + .7 * u; B.op = Math.min(1, u * 1.6); for (const v of els) v.style.opacity = B.op; put(); }).catch(() => {}); }
      const sweepMs = tv(C, "sweep") * Math.max(1, list.length - 1);
      tween(sweepMs + 200, EASE.sine, (u) => { B.a = lerp(a0, a1, u); put(); }).catch(() => {});
      await wait(160); markGate();
      for (const [i, t] of list.entries()) { sfx("earth3", .45); const p = tv(C, "res") === 1 && i === 0 ? 0 : 1;
        if (hitHero(t, 96, "earth", { key: "001_hit_physical", scale: 1.1, tier: "heavy", p })) { for (let k = 0; k < 8; k++) ember("hit", OX(t) + rndFx(-40, 40), OY(t) - rndFx(10, 120), SMOG, { life: 900 }); petrify(t, 520); }
        await wait(tv(C, "sweep")); }
      await wait(Math.max(200, tv(C, "pour") - 160 - sweepMs)); sfx("wind4", .3); tween(420, EASE.in, (u) => { B.gr = 1 - .35 * u; put(); }).catch(() => {}); await fire.stop(420); rumble(false); await wait(700); } },
    { name: "Dust settles", run: async () => { const g = gateF(), m = gpt(g, "maw");
      for (let k = 0; k < 10; k++) addP("field", { x: m.x + rnd(-30, 30), y: m.y + rnd(-20, 20), vx: rnd(-.04, .02), vy: rnd(-.09, -.04), life: rnd(900, 1500), r: rnd(12, 26), comp: "source-over", draw: (c, p, u) => glow(c, p.x, p.y, p.r * (1 + u), "70,95,55", .5 * (1 - u)) });
      fdim(0, 600).catch(() => {}); heat(g, 0, 700).catch(() => {}); camNudge(0, 1, 700).catch(() => {}); await lean(g, 0, 600, EASE.sine); await wait(150); } },
  ] });

// ── Iron Grasp · Front, one, Physical + Grappled (low)
def("grasp", { status: "approved", name: "Iron Grasp", boss: "face", tag: "Front · one · Grappled", icon: "i_grasp", side: "front",
  intro: "An iron chain lashes out from the dragon's claw, coils round one hero in Front and yanks them a step toward the wall. After the move the game's own grapple chain holds them.",
  tune: [T("throw", "Chain flight (ms)", 280, 150, 600), T("pull", "Yank distance (px)", 34, 0, 90, 2), TO("res", "Result", ["hit (grabbed)", "miss"], 0)],
  beats: [
    { name: "Claw flexes", run: async () => { const g = gateF(); sfx("equip", .4); await lean(g, 1.4, 300, EASE.sine); await wait(60); } },
    { name: "Chain lashes out", gate: true, run: async (C) => { const g = gateF(), t = frontHeroes()[0], hit = tv(C, "res") === 0, ms = tv(C, "throw");
      lean(g, -1.2, 140).catch(() => {}); sfx("swingf", .4); sfx("key", .35);
      const ch = chain(gpt(g, "claw"), () => hit ? center(t) : { x: center(t).x - 90, y: center(t).y + 40 }, { ms, life: hit ? ms + 260 + 220 + 500 : ms + 260 });   // = when it is stopped below (game: its whole life)
      await wait(ms); markGate();
      if (!hit) { missFx(t); sfx("close", .3); await wait(260); ch.stop(); return; }
      sfx("close", .5); sfx("blow1", .45); clip("057_bind", feet(t), { scale: t.s * .8 }); dmgNum(t.id, numAt(t), 34, { element: "physical" }); hitReact(t, "normal");
      ring(feet(t), { rgb: IRON, r0: 60, r1: 20, ms: 300, sy: .35, w: 5, layer: "hit", s: t.s });
      await wait(260); await slide(t, -FRONT_DIR * tv(C, "pull"), 220, t.dy, EASE.out);
      statusTag(t, "Grappled", "200,205,220"); await wait(500); ch.stop(); } },
    { name: "Settle", run: async () => { await lean(gateF(), 0, 420, EASE.sine); await wait(200); } },
  ] });

// ── Tail Lash (was Hinge Lash) · Behind, one, Physical, 50% Confused (low)
def("lash", { status: "approved", name: "Tail Lash", boss: "back", tag: "Behind · one · Physical · Confused 50%", icon: "i_lash", side: "behind",
  intro: "The tail coils against the back plating, then whips out at one hero Behind like a door swinging on its hinge.",
  tune: [T("coil", "Coil (ms)", 380, 200, 800), T("shake", "Hit shake (px)", 6, 0, 18, 1), TO("conf", "Confused lands", ["yes", "no"], 0), TO("res", "Result", ["hit", "miss"], 0)],
  beats: [
    { name: "Tail coils", run: async (C) => { const g = gateB(); sfx("swingb", .3); sfx("dash", .25); await lean(g, -1.8, tv(C, "coil"), EASE.sine); } },
    { name: "Lash", gate: true, run: async (C) => { const g = gateB(), t = behindHeroes()[0], tip = gpt(g, "tail");
      lean(g, 1.6, 120, EASE.in).catch(() => {}); sfx("swingf", .5); gfx("dg_lash", { x: tip.x - 60 * MIR(), y: tip.y + 40 }, { len: Math.max(120, (OX(t) - tip.x) * MIR() + 80), flip: MIR() < 0 });
      await wait(200); markGate(); sfx("blow3", .55); crescent(center(t), { ang: -.35, len: 190 * t.s, w: 30 * t.s, rgb: "235,225,255", ms: 240 });
      if (hitHero(t, 64, "physical", { p: tv(C, "res") === 0 ? 1 : 0 })) { shake(tv(C, "shake"), 240);
        if (tv(C, "conf") === 0) { await wait(380); sfx("confuse", .4); clip("063_confusion", center(t), { scale: t.s * .6 }); statusTag(t, "Confused", "230,190,255"); } }
      await wait(300); } },
    { name: "Settle", run: async () => { await lean(gateB(), 0, 480, EASE.sine); await wait(200); } },
  ] });

// ── Rubble Spit · either side, one, Earth, 30% Stunned (low)
// the game: Behind when the target stands on the back side of the wall (the page: the "Target stands" select)
const spitBack = (C) => (IN_GAME ? !!TARGET && (OX(TARGET) - FOOT.gateF.x) * FRONT_DIR < 0 : tv(C, "where") === 0);
def("spit", { status: "approved", name: "Rubble Spit", boss: "both", tag: "Either side · one · Earth · Stunned 30%", icon: "i_spit", side: "pick",
  intro: "The Gate spits a lump of rubble at one hero. Behind, it bursts out of the hole in the back plating; in Front, the dragon coughs it out of its maw.",
  tune: [TO("where", "Target stands", ["Behind (back look)", "Front (face look)"], 0), T("flight", "Rubble flight (ms)", 460, 300, 900), T("arc", "Arc height (px)", 150, 0, 300, 10), T("big", "Rubble size %", 400, 60, 600, 10), TO("stun", "Stunned lands", ["yes", "no"], 0)],
  view: (C) => (tv(C, "where") === 0 ? "behind" : "front"),
  beats: [
    { name: "Gathers rubble", run: async (C) => { const back = spitBack(C), g = back ? gateB() : gateF(), m = gpt(g, back ? "hole" : "maw");
      sfx("earth1", .35); rumble(true, 1.5); sift(g, 10); await lean(g, (back ? -1 : 1) * 1.6, 360, EASE.sine);
      for (let k = 0; k < 8; k++) homing("hit", { x: m.x + rndFx(-90, 90), y: m.y + rndFx(-60, 60) }, m, DUSTC, { ms: 300, arc: 20, r: 3 }); await wait(160); rumble(false); } },
    { name: "Spit", gate: true, run: async (C) => { const back = spitBack(C), g = back ? gateB() : gateF(), m = gpt(g, back ? "hole" : "maw");
      const t = back ? behindHeroes()[0] : frontHeroes()[0];
      lean(g, (back ? 1 : -1) * 1.4, 120, EASE.in).catch(() => {}); sfx("spit", .5); const big = tv(C, "big") / 100; dustBurst(m, { n: 10, s: 1.2 * big, rgb: DUSTC });
      await rubble(m, center(t), { ms: tv(C, "flight"), arc: tv(C, "arc"), s: big }); markGate();
      gfx("dg_dirt", feet(t), { h: hgt(t) * 1.3 * Math.sqrt(big) }); sfx("earth3", .55); sfx("blow3", .4); shake(6, 240);
      if (hitHero(t, 58, "earth", { key: "001_hit_physical", scale: .9 })) { shards("hit", center(t), "140,110,96", 18, .6 * big);
        if (tv(C, "stun") === 0) { await wait(360); clip("064_paralyze", center(t), { scale: t.s * .5 }); statusTag(t, "Stunned", "255,230,120"); } }
      await wait(300); } },
    { name: "Settle", run: async (C) => { const g = spitBack(C) ? gateB() : gateF(); await lean(g, 0, 460, EASE.sine); await wait(400); } },
  ] });

// ── Settle · the AI's "do nothing" turn (low)
def("settle", { status: "approved", name: "Settle", boss: "both", tag: "Self · holds still", icon: "i_settle", side: "pick",
  intro: "The Gate grinds in its frame and holds still: a shudder, a little grit from the top, a low grinding.",
  tune: [TO("where", "Side on screen", ["Front (face look)", "Behind (back look)"], 0), T("ms", "Shudder (ms)", 700, 300, 1400), T("px", "Shudder (px)", 2, 0, 6, .5)],
  view: (C) => (tv(C, "where") === 0 ? "front" : "behind"),
  beats: [
    { name: "Grinds in place", gate: true, run: async (C) => { const g = gateOn(); markGate(); sfx("machine", .3); sfx("earth1", .22); rumble(true, tv(C, "px")); sift(g, 14);
      await lean(g, .5, tv(C, "ms") / 2, EASE.sine); await lean(g, 0, tv(C, "ms") / 2, EASE.sine); rumble(false); await wait(500); } },
  ] });

// ── Gate Crash · Overdrive, everyone in Front, Physical (HIGH)
// New art: the charge pose (ChatGPT, the approved image workflow) swapped in for the rush and the impact. Without it the idle
// look leans into the charge.
// The pose is a still on a 900 x 938 canvas (same art density and foot row as the idle's 744 x 938), laid over the idle video
// inside the Gate's body, so it takes every move / lean / flip of the look.
// game: the pose replaces the face look on the stage (900 x 938, idle's foot 278 of 744 centred: 356 of 900)
function crashPose(on) { if (IN_GAME) { DG.tex = on && M.sprites.gate_ram ? { url: M.sprites.gate_ram, anchor: [.3956, .9915], flip: 1 } : null; return; }
  const g = gateF(); if (!g || FAST) return; let im = g.body.querySelector("img.dgpose");
  if (!on || !M.sprites.gate_ram) { if (im) im.remove(); g.media.style.opacity = ""; return; }
  if (!im) { im = document.createElement("img"); im.className = "dgpose"; im.src = M.sprites.gate_ram; g.body.style.position = "relative"; g.body.appendChild(im); }
  const k = g.pxK, w = 900 * k, h = 938 * k;
  Object.assign(im.style, { position: "absolute", left: ((g.wb - w) / 2) + "px", top: (g.hb - h) + "px", width: w + "px", height: h + "px", pointerEvents: "none", filter: g.media.style.filter });
  g.media.style.opacity = 0; }
def("crash", { status: "approved", name: "Gate Crash", boss: "over", tag: "Overdrive · everyone in Front · Physical · Crush", icon: "i_crash", side: "front",
  intro: "The bar is full. The whole Gate tears loose from its frame, rears back, then rams across the Front side and flattens everyone standing there, before it drags itself back into place.",
  rules: "Free action; fires when the Overdrive bar fills. Everyone Behind is untouched: the camera stays on the Front.",
  tune: [T("tell", "Tremor tell (ms)", 1100, 500, 2000), T("rear", "Pull back (px)", 70, 0, 160, 5), T("rush", "Rush (ms)", 560, 200, 900, 10), T("reach", "How far it rams (px past the last hero)", 60, -100, 200, 10),
    T("flat", "Pancake % (height left)", 22, 5, 60, 1), T("peel", "Peel-up delay (ms)", 2600, 0, 4000, 20), T("kb", "Knockback (px)", 75, 0, 200, 5), T("debris", "Impact debris %", 100, 0, 200, 10), T("dust", "Dust puffs per second", 14, 0, 30, 1), T("shake", "Impact shake (px)", 20, 0, 40, 1), T("back", "Drag back (ms)", 1300, 700, 2400, 50),
    T("rdim", "Rush dim %", 55, 0, 85, 5), T("blur", "Background blur (px)", 3.5, 0, 10, .25), T("par", "Parallax background strength (0 to 1)", .85, 0, 1, .05), T("parSpeed", "Parallax speed (px per ms)", 1.4, .1, 3, .05),
    TO("pose", "Charge art", ["new charge pose", "idle look, leaning"], 0), TO("res", "Result", ["all hit", "one dodges"], 0), TO("stone", "Targets Petrified (Construct)", ["no", "yes: 200% damage, the stone shatters"], 0)],
  beats: [
    { name: "The bar is full", note: "tremor, dust from the top, the cracks flare red", run: async (C) => { const g = gateF(), ms = tv(C, "tell");
      if (tv(C, "stone") === 1) for (const t of frontHeroes()) petrify(t, 0, { quiet: true });   // page set-up: they were Petrified earlier
      sfx("quake", .45); growl(C, .3); rumble(true, 2); fdim(.32, ms * .5, "#000").catch(() => {}); heat(g, 1, ms * .7, "255,40,30").catch(() => {});
      const iv = setInterval(() => sift(g, 4, { spread: 420 }), 120); TIMERS.push(iv); camNudge(60, .9, ms, EASE.sine).catch(() => {});
      await wait(ms); clearInterval(iv); } },
    { name: "Tears loose and pulls back", run: async (C) => { const g = gateF(); rumble(true, 3.5); sfx("collapse1", .5); sfx("crack", .4);
      celDust(g, FRONT_DIR, { n: 4 }); for (const k of ["top", "breach"]) shards("field", gpt(g, k), STONE, 10, .5);
      const dust = dustStream(g, FRONT_DIR, tv(C, "dust") * .7);
      await Promise.all([slide(g, -FRONT_DIR * tv(C, "rear"), 520, g.dy, EASE.out), lean(g, 3, 520, EASE.out)]); dust.stop(); rumble(false); await wait(140); } },
    { name: "Rams forward", run: async (C) => { const g = gateF(), list = frontHeroes(); if (tv(C, "pose") === 0) crashPose(true);
      // nobody in Front: it rams the empty bridge a fixed way out
      const xs = list.map((t) => OX(t)), lastX = !xs.length ? FOOT.gateF.x + FRONT_DIR * EMPTY_REACH : FRONT_DIR < 0 ? Math.min(...xs) : Math.max(...xs); const to = (lastX + FRONT_DIR * tv(C, "reach")) - FOOT.gateF.x;   // where the wall's foot ends up (dx)
      sfx("dash", .7); sfx("wind7", .5); sfx("charge", .45); speedLines(true, { angle: FRONT_DIR < 0 ? 180 : 0, alpha: .6, n: 34 });
      const ms = tv(C, "rush"); fdim(tv(C, "rdim") / 100, 160, "#000").catch(() => {}); dgBlur(tv(C, "blur"), 200).catch(() => {});
      const par = dgParallax(tv(C, "par"), tv(C, "parSpeed"), -FRONT_DIR, ms + 160);
      let on = true; (async () => { while (on && !FAST) { afterimage(g, { opacity: .5, ms: 340, filter: "brightness(.75) sepia(1) hue-rotate(-30deg) saturate(3.5)" }); await wait(28); } })();
      const dust = dustStream(g, -FRONT_DIR, tv(C, "dust") * 1.6, { s: 1.35 });
      { const ax = xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : lastX; camNudge(ax + 260 - viewAt("front").x, .9, ms + 120, EASE.in).catch(() => {}); }
      await Promise.all([slide(g, to, ms, g.dy, EASE.inCubic), lean(g, tv(C, "pose") === 0 ? 0 : -4, ms, EASE.in)]); on = false; dust.stop(); } },
    { name: "Impact", gate: true, run: async (C) => { const g = gateF(), list = frontHeroes(), dodge = tv(C, "res") === 1 ? list[0] : null, stone = tv(C, "stone") === 1; speedLines(false); markGate();
      dgBlur(0, 260).catch(() => {}); fdim(.25, 260, "#000").catch(() => {});
      flash("#fff", 1, 20, 70).then(() => wait(50)).then(() => flash("#fff", .9, 20, 260)).catch(() => {});   // white strobe: two frames sfx("collapse3", .55); sfx("blowL", .6); shake(tv(C, "shake"), 520); rumble(true, 4);
      const fl = tv(C, "flat") / 100; celDust(g, -FRONT_DIR, { n: 3, s: 1.5, span: [-100, 140] }); celDust(g, FRONT_DIR, { n: 2, s: 1.3, span: [-100, 140] });
      for (const t of list) { if (t === dodge) { sfx("evade", .45); statusTag(t, "Dodged", "220,220,220"); moveActor(t, OX(t) + FRONT_DIR * 140, OY(t) + 40, 380, EASE.out, { hop: 30 }).catch(() => {}); continue; }
        t.flat = true; if (t.el) t.el.style.zIndex = 4100; squash(t, 1 + (1 - fl) * .95, fl, 60, EASE.out).catch(() => {}); gfx("dg_slam", feet(t), { h: hgt(t) * 1.9 }); }
      // r5: no hit-stop. The slab follows through a little and rocks back while the impact bursts play
      const follow = slide(g, g.dx + FRONT_DIR * 26, 140, g.dy, EASE.out).catch(() => {});
      const db = tv(C, "debris") / 100, hitL = list.filter((t) => t !== dodge);
      if (hitL.length) { const f = hitL.reduce((a, b) => ((OX(b) - OX(a)) * FRONT_DIR > 0 ? b : a)); gfx("dg_thud", { x: OX(f) - 40 * FRONT_DIR, y: OY(f) - hgt(f) * .35 }, { h: hgt(f) * 2.6 }); }
      for (const t of hitL) { const c = center(t);
        gfx("dg_crit", c, { h: hgt(t) * 2.4 }); sparks(c, Math.round(16 * db), "255,236,200", 1);
        shards("hit", c, STONE, Math.round(26 * db), 1.15); shards("hit", feet(t), "120,100,92", Math.round(14 * db), .9);
        gfx("dg_celdust", feet(t), { h: hgt(t) * 1.1 }); gfx("dg_celdust", feet(t), { h: hgt(t) * 1.1, flip: true }); }
      for (const t of list) { if (t === dodge) continue; clip("001_hit_physical", center(t), { scale: t.s * 1.6, z: 4000 });
        if (stone && t.stone) shatter(t);   // Construct: 200% and the stone look breaks off
        dmgNum(t.id, numAt(t), stone ? 462 : 231, { element: "physical" }); hitReact(t, "heavy");
        // knockback: the pancake skids away from the slab along the floor, still flat
        const kb = tv(C, "kb") * rnd(.85, 1.15); if (kb) { slide(t, t.dx + FRONT_DIR * kb, 300, t.dy, EASE.outCubic).catch(() => {}); gfx("dg_celdust", feet(t), { h: hgt(t) * .9, flip: true }); } }
      await follow; rumble(false); } },   // r6: no pause, straight into the drag home
    { name: "Drags itself back", run: async (C) => { const g = gateF(), ms = tv(C, "back"); crashPose(false); sfx("earth5", .35); rumble(true, 1.5);
      // the pancakes stay flat while the slab is still on them, then peel up and boing back (each a beat apart)
      (async () => { await wait(tv(C, "peel")); let i = 0; for (const t of frontHeroes()) if (t.flat) { peelUp(t).catch(() => {}); await wait(110 + 40 * i++); } })();
      const dust = dustStream(g, FRONT_DIR, tv(C, "dust") * .6, { s: 1 }); let on = true;
      heat(g, 0, ms).catch(() => {}); fdim(0, ms).catch(() => {}); camNudge(0, 1, ms, EASE.sine).catch(() => {});
      await Promise.all([slide(g, 0, ms, 0, EASE.quad), lean(g, 0, ms * .6, EASE.sine)]); on = false; dust.stop(); rumble(false); shake(4, 200);
      // the pancakes peel up first, then walk back to their spots
      const n = frontHeroes().filter((t) => t.flat).length; await wait(Math.max(300, tv(C, "peel") - ms + n * 150 + 500));
      for (const t of frontHeroes()) if (t.dx || OX(t) !== t.x) goHome(t, 420).catch(() => {}); await wait(450); } },
  ] });
