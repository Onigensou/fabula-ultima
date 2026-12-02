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
// Round 2 (user: "fire effects need to be bigger, increase animation budget, this is an ultimate move"): a three-act ultimate.
def("volcano", { status: "approved", who: "hina", boss: "sp", foes: 2, name: "Volcano", icon: "i_volcano", tag: "Heroic spell · one creature, or every enemy",
  changes: [{ id: "v3-pillars", re: "screenwide fx and particle is good, nice addition, keep it, but the flame pillar vfx itself needs to be a lot bigger", text: "The screen-wide heat and particles are kept. The pillars are much bigger: size 420% by default (your 320% was the old maximum; the slider now goes to 600%), 4 pillars per target and a 190 ms freeze, from your sliders." }, { id: "v2-ultimate", re: "fire effects need to be bigger, increase animation budget, this is an ultimate moves", text: "Rebuilt as an ultimate in three acts: the heat builds over the whole field (red dim, rising embers, a growing rumble), the ground splits from the caster to the foes and magma pools open under them, then a great central eruption plus three pillars around each target, lava thrown in arcs, a hard flash and a long shake. About twice as long." }],
  intro: "An ultimate in three acts. The heat builds over the whole field, the ground splits open toward the foes, then the planet erupts: a great central column and pillars of magma under every target, lava raining down after.",
  rules: "The menu picks one creature (50) or every enemy (30). Ignores Resistances and Immunities; numbers are the game's.",
  tune: [TO("mode", "The choice", ["One creature", "Every enemy"], 1), TO("res", "Result", RES_MULTI, 0), T("charge", "Heat build-up (ms)", 1500, 600, 2600, 20), T("split", "Ground splitting (ms)", 900, 400, 1600, 20), T("pillars", "Pillars per target", 4, 1, 6, 1), T("size", "Fire size (%)", 420, 150, 600, 10), T("gap", "Time between targets (ms)", 220, 60, 500, 10), T("shk", "Shake (px)", 24, 0, 40, 1), T("stop", "Freeze on the eruption (ms)", 190, 0, 400, 10), T("dim", "Scene dim (%)", 60, 0, 85, 5), T("dmg", "Damage, example", 30, 10, 80, 1), TP()],
  beats: [
    { name: "The heat builds", note: "the field reddens, embers rise everywhere, the rumble grows", run: async (C) => { const a = WA(), all = w3Take(C) === 1; C.L = w3Targets(C, all); C.R = bbResults(C, C.L, true); const ms = tv(C, "charge");
      fdim(tv(C, "dim") / 100, 500, "#2a0700").catch(() => {}); sfx("fire1", .45); sfx("magic3", .35); sfx("earth1", .3); rumble(true); lean(a, -8 * a.baseFlip, 400).catch(() => {}); liftTo(a, 10 * a.s, 600).catch(() => {});
      for (let i = 0; i < 3; i++) ring(feet(a), { rgb: W3_FIRE, r0: 10, r1: 180 + i * 60, ms: ms * .8, w: 5, s: a.s });
      addP("screen", { x: 0, y: 0, life: ms + 2600, draw: (c, p, u) => { const k = Math.min(1, u * 3) * (u > .85 ? (1 - u) / .15 : 1); const g = c.createLinearGradient(0, H, 0, H * .35); g.addColorStop(0, `rgba(255,80,20,${.28 * k})`); g.addColorStop(1, "rgba(255,80,20,0)"); c.fillStyle = g; c.fillRect(0, 0, W, H); } });
      for (let i = 0; i < nP(C, 60); i++) addP("hit", { x: rnd(0, W), y: H + 10, vy: rnd(-.35, -.15), vx: rnd(-.05, .05), life: rnd(1200, 2400), r: rnd(2, 4.5), draw: (c, p, u) => glow(c, p.x, p.y, p.r * 3, W3_FIRE, .9 * (1 - u)) });
      flashActor(a, "#ff9a5a", ms).catch(() => {}); for (let s = 2; s <= 8; s += 2) { shake(s, ms / 4).catch(() => {}); await wait(ms / 4); } } },
    { name: "The ground splits", note: "a seam runs to the foes, magma pools open under them", run: async (C) => { const a = WA(), ms = tv(C, "split"); sfx("earth3", .55); sfx("crash", .35);
      for (const t of C.L) { const p0 = feet(a), p1 = feet(t), n = 9, pts = Array.from({ length: n + 1 }, (_, i) => ({ x: lerp(p0.x, p1.x, i / n) + (i && i < n ? rnd(-18, 18) : 0), y: lerp(p0.y, p1.y, i / n) + (i && i < n ? rnd(-10, 10) : 0) }));
        addP("ground", { x: 0, y: 0, life: ms + 2600, draw: (c, _, u) => { const k = Math.min(1, u * (ms + 2600) / ms), m = Math.max(1, Math.floor(k * n)), out = u > .8 ? (1 - u) / .2 : 1; c.lineCap = "round";
          for (const [w, rgb, al] of [[14, W3_MAGMA, .35], [6, W3_FIRE, .9], [2, "255,240,200", 1]]) { c.strokeStyle = `rgba(${rgb},${al * out})`; c.lineWidth = w; c.beginPath(); c.moveTo(pts[0].x, pts[0].y); for (let i = 1; i <= m; i++) c.lineTo(pts[i].x, pts[i].y); c.stroke(); } } });
        addP("ground", { x: OX(t), y: OY(t), life: ms + 2600, draw: (c, p, u) => { const k = EASE.out(Math.min(1, u * 2.2)), out = u > .8 ? (1 - u) / .2 : 1; c.fillStyle = `rgba(${W3_MAGMA},${.55 * k * out})`; c.beginPath(); c.ellipse(p.x, p.y, wid(t) * 1.1 * k, wid(t) * .32 * k, 0, 0, Math.PI * 2); c.fill(); glow(c, p.x, p.y, wid(t) * .8 * k, W3_FIRE, .4 * out); } });
        crack(feet(t), t.s * 2); }
      shake(10, ms).catch(() => {}); await wait(ms); } },
    { name: "Eruption", gate: true, note: "a great central column, pillars around every target, lava thrown", run: async (C) => { rumble(false); const size = tv(C, "size") / 100;
      const cx = C.L.reduce((s, t) => s + OX(t), 0) / C.L.length, cy = C.L.reduce((s, t) => s + OY(t), 0) / C.L.length + 10;
      sfx("explosion1", .6); sfx("fire3", .5); bbStopAfter(bbFx("fire_pillar", { x: cx, y: cy }, C.L[0], size * 1.25), 1800, 400); markGate();
      flash("#ffd2a0", .6, 30, 320).catch(() => {}); shake(tv(C, "shk"), 700).catch(() => {}); await hitstop(tv(C, "stop"));
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], r = C.R[i], n = tv(C, "pillars"); sfx(i % 2 ? "explosion2" : "explosion1", .5);
        for (let k = 0; k < n; k++) { const an = (k / n) * Math.PI * 2 + .4, pt = k === 0 ? feet(t) : { x: OX(t) + Math.cos(an) * wid(t) * .55, y: OY(t) + Math.sin(an) * wid(t) * .18 };
          bbStopAfter(bbFx("fire_pillar", pt, t, (k === 0 ? 1 : .7) * size * (C.L.length > 1 ? .85 : 1)), 1500, 350); }
        if (r.hit) { gameNum(t, tv(C, "dmg") + (C.L.length > 1 ? 0 : 20), { element: "fire" }); hitReact(t, "strong"); npcBar(t, 240, 190, 240); } else gameNum(t, 0, { kind: "miss" });
        for (let k = 0; k < nP(C, 8); k++) { const q = { x: OX(t) + rnd(-160, 160), y: OY(t) + rnd(-30, 40) }; fly(center(t), q, { ms: rnd(500, 800), arc: rnd(80, 160), ease: EASE.lin, draw: (c) => { glow(c, 0, 0, 12, W3_FIRE, .9); glow(c, 0, 0, 5, "255,240,200", 1); } }).then(() => { ember("hit", q.x, q.y, W3_FIRE, { life: 700 }); dustBurst(q, { n: 3, s: .6 }); }).catch(() => {}); }
        shake(tv(C, "shk") * .6, 300).catch(() => {}); await wait(tv(C, "gap")); }
      await wait(1100); } },
    { name: "Ash", note: "embers and ash fall, the heat fades", run: async (C) => { for (let i = 0; i < nP(C, 30); i++) addP("hit", { x: rnd(0, W), y: rnd(-40, H * .4), vy: rnd(.05, .14), vx: rnd(-.03, .03), life: rnd(1000, 1600), r: rnd(1.5, 3), draw: (c, p, u) => glow(c, p.x, p.y, p.r * 2.5, "255,150,90", .7 * (1 - u)) });
      fdim(0, 800).catch(() => {}); liftTo(WA(), 0, 400).catch(() => {}); lean(WA(), 0, 300).catch(() => {}); await wait(800); } },
  ] });

// ═════════ Comet (Entropist Heroic spell): 60 to one, or 40 to every enemy; no type, ignores Resistances and Immunities.
// Round 2 (user: "increase animation budget, comet size can be bigger, the speed it falls down is more slower and dramatic, add screenshake").
def("comet", { status: "approved", who: "hina", boss: "sp", foes: 2, name: "Comet", icon: "i_comet", tag: "Heroic spell · typeless · one creature, or every enemy",
  changes: [{ id: "v7-purple", re: "is it possible to make the explosion vfx at the end have purple color sceheme as well, currently it's the only fx with yellow color so it stands out from the rest of the action theme", text: "The impact clip is now a purple recolour of the same hammer-blow (astral violet to white, violet-grey stone), so the whole move stays in one colour scheme. Your sliders are the new defaults: rift size 245%, rift height 400 px, comet size 450%. The rift height and comet size sliders go higher now." }, { id: "v6-riftpos", re: "good direction, move the rift up the screen a bit, give me rift position cfg", text: "The rift sits higher now (200 px above the targets' heads, was 130). Two new sliders place it: \"Rift height above the targets\" (60 to 400 px) and \"Rift sideways shift\" (-400 to 400 px, minus is left). It may run off the top edge when set high; the comet always starts from its heart." }, { id: "v5-bigrift", re: "increase the size of the rift by a lot", text: "The rift is now 2.3 times as wide, with a new slider \"Rift size\" (100 to 350%). Its flare ring and sparkles grow with it. Your sliders are the new defaults: comet size 300%, fall 2060 ms, shake 40 px, particle density 250%, example damage 90. The comet size, shake and particle sliders go higher now, so you can push further." }, { id: "v4-fromrift", re: "make it clear that the comet comes out from the rift: rift open > comet comes out from the rift", text: "The comet now starts in the heart of the rift, small and tail-less, and grows to full size as it pushes out (its tail stretching behind it over the first half of the fall), while the rift flares white with a ring of light on its face. Order: rift opens, holds, flares, the comet comes out, falls, impact." }, { id: "v3-onecomet", re: "instead of individuals comet for each target, do one big one that just falls on the enemy side instead", text: "One great comet now, for the whole enemy side: it lands among the targets (on the target, with one creature) and every target takes its number from the one impact. Your sliders are the new defaults: size 180%, fall 1860 ms, 150 ms between the numbers. The impact is wider to match (shockwave, rays, debris)." }, { id: "v2-dramatic", re: "increase animation budget, comet size can be bigger, the speed it falls down is more slower and dramatic, add screenshake", text: "One great comet per target now (about four times the size, a long burning tail), falling slowly over 1.4 s with its shadow growing on the ground, a rumble while it falls, then a heavy impact: white flash, shockwave ring, debris thrown and a long shake. The rift is bigger and the whole move runs about twice as long." }],
  intro: "A great rift to the Cosmos tears open over the field. One comet per target drops through it, slow and enormous, its shadow growing on the ground, and strikes with a white flash and a shockwave; the rift folds shut.",
  rules: "The menu picks one creature (60) or every enemy (40). No damage type, ignores Resistances and Immunities.",
  tune: [TO("mode", "The choice", ["One creature", "Every enemy"], 1), TO("res", "Result", RES_MULTI, 0), T("open", "Rift opening (ms)", 1300, 600, 2200, 20), T("fall", "Fall time (ms)", 2060, 600, 3400, 20), T("gap", "Time between the numbers (ms)", 150, 0, 600, 10), T("rift", "Rift size (%)", 245, 100, 350, 5), T("rifty", "Rift height above the targets (px)", 400, 60, 600, 5), T("riftx", "Rift sideways shift (px)", 0, -400, 400, 10), T("size", "Comet size (%)", 450, 80, 600, 5), T("shk", "Impact shake (px)", 40, 0, 60, 1), T("stop", "Freeze on impact (ms)", 160, 0, 400, 10), T("dim", "Scene dim (%)", 70, 0, 90, 5), T("dmg", "Damage, example", 90, 10, 120, 1), T("parts", "Particle density (%)", 250, 0, 400, 10)],
  beats: [
    { name: "The rift opens", note: "the sky darkens, a great portal above the field", run: async (C) => { const a = WA(), all = w3Take(C) === 1; C.L = w3Targets(C, all); C.R = bbResults(C, C.L, true);
      fdim(tv(C, "dim") / 100, 600, "#06031a").catch(() => {}); sfx("magic4", .45); sfx("darkness2", .4); lean(a, -10 * a.baseFlip, 400).catch(() => {}); liftTo(a, 8 * a.s, 600).catch(() => {});
      const cx = C.L.reduce((s, t) => s + OX(t), 0) / C.L.length + tv(C, "riftx"), top = Math.max(-60, Math.min(...C.L.map((t) => OY(t) - hgt(t))) - tv(C, "rifty")); C.rift = { x: cx, y: top }; C.riftOpen = 1;
      const open = tv(C, "open"), RS = tv(C, "rift") / 100, R = 230 * RS, life = open + tv(C, "fall") + C.L.length * tv(C, "gap") + 2600;
      C.riftK = 0; addP("hit", { x: cx, y: top, life, draw: (c, p, u) => { C.riftK = C.riftOpen ? Math.min(1, C.riftK + .025) : Math.max(0, C.riftK - .05); const k = EASE.out(C.riftK); if (k <= 0) return; const t = u * life;
        C.riftFlare = Math.max(0, (C.riftFlare || 0) - .02); const fl = C.riftFlare;
        c.save(); c.translate(p.x, p.y); c.scale(1, .32); glow(c, 0, 0, R * 1.7 * k * (1 + fl * .5), W3_ASTRAL, .4 + .5 * fl); c.fillStyle = `rgba(${W3_VOID},${.96 * k})`; c.beginPath(); c.arc(0, 0, R * k, 0, Math.PI * 2); c.fill();
        c.strokeStyle = `rgba(${W3_ASTRAL},${.95 * k})`; c.lineWidth = 8; c.beginPath(); c.arc(0, 0, R * k, 0, Math.PI * 2); c.stroke();
        for (let i = 0; i < 9; i++) { const an = i * Math.PI * 2 / 9 + t / 380; c.strokeStyle = `rgba(255,255,255,${.5 * k})`; c.lineWidth = 2.5; c.beginPath(); c.arc(0, 0, R * k * (.35 + (i % 3) * .2), an, an + 1); c.stroke(); }
        for (let i = 0; i < 22; i++) { const an = i * 2.4 + t / 900, rr = R * k * ((i * .37) % 1); glow(c, Math.cos(an) * rr, Math.sin(an) * rr, 6 * Math.sqrt(RS), "255,255,255", .8 * k); }
        if (fl > 0) { glow(c, 0, 0, R * .9 * k * fl, "255,255,255", .9 * fl); }
        c.restore(); } });
      C.riftR = R; twinkles({ x: cx, y: top }, { n: nP(C, 24), r: R * 1.05, rgb: W3_ASTRAL }); rumble(true); shake(4, open).catch(() => {}); await wait(open); } },
    { name: "The comet falls", gate: true, note: "one great comet on the enemy side, slow, its shadow growing", run: async (C) => { const S = tv(C, "size") / 100, fall = tv(C, "fall");
      // one comet for the whole enemy side: it lands among the targets (on the target, with one)
      const q = { x: C.L.reduce((s, t) => s + center(t).x, 0) / C.L.length, y: C.L.reduce((s, t) => s + OY(t), 0) / C.L.length - 30 }, p = { x: C.rift.x, y: C.rift.y }, t0 = C.L[0];   // out of the rift's heart
      sfx("wind7", .5); sfx("magic2", .35); sfx("earth1", .3);
      addP("ground", { x: q.x, y: q.y + 30, life: fall + 200, draw: (c, pp, u) => { const k = EASE.in(Math.min(1, u * 1.1)); c.fillStyle = `rgba(10,0,30,${.6 * k})`; c.beginPath(); c.ellipse(pp.x, pp.y, 260 * S * (.15 + .85 * k), 80 * S * (.15 + .85 * k), 0, 0, Math.PI * 2); c.fill(); } });
      const head = 46 * S * t0.s, tail = 340 * S * t0.s; shake(6, fall).catch(() => {});
      // the rift flares as the comet pushes out of it: a burst of light and a ring on the portal face
      C.riftFlare = 1; sfx("magic4", .4); ring(C.rift, { rgb: "255,255,255", r0: 40, r1: C.riftR * 1.3, ms: 700, w: 6, sy: .32, layer: "hit" }); twinkles(C.rift, { n: nP(C, 18), r: C.riftR * .9, rgb: W3_ASTRAL });
      // the clock moves with wait(), not with a particle: start the fall, then wait it out (an awaited fly left the page clock behind)
      fly(p, q, { ms: fall, ease: EASE.in, draw: (c, pp) => { const e = Math.max(.12, Math.min(1, pp.t / (fall * .3))), tl = tail * Math.min(1, pp.t / (fall * .55)), hd = head * e; c.globalCompositeOperation = "lighter";
        for (let k = 0; k < 4; k++) { c.fillStyle = `rgba(${W3_ASTRAL},${.22 - k * .04})`; bladePoly(c, 0, 0, -tl * (1 - k * .18), 0, hd * (1.6 - k * .3)); }
        glow(c, 0, 0, hd * 2.2, W3_ASTRAL, .85); glow(c, 0, 0, hd, "255,255,255", 1); for (let k = 0; k < 4; k++) glow(c, -rnd(20, Math.max(30, tl * .8)), rnd(-hd * .5, hd * .5), rnd(4, 10) * e, "255,255,255", .7); } }).catch(() => {}); await wait(fall);
      markGate(); sfx("explosion1", .7); sfx("explosion2", .5); sfx("crash", .45); flash("#f2ecff", .8, 30, 420).catch(() => {});
      bbStopAfter(bbFx("astral_smite", { x: q.x, y: q.y + 30 }, t0, 2.2 * S), 1000, 350); ring({ x: q.x, y: q.y + 30 }, { rgb: W3_ASTRAL, r0: 30, r1: 520, ms: 900, w: 10, s: 1 }); ring({ x: q.x, y: q.y + 30 }, { rgb: "255,255,255", r0: 20, r1: 380, ms: 650, w: 4, s: 1 });
      impactRays(q, nP(C, 30), 22, 520 * S, 480, "230,220,255"); shards("hit", q, W3_ASTRAL, nP(C, 40), 1.6); crack({ x: q.x, y: q.y + 30 }, 2.6 * S);
      for (const t of C.L) dustBurst(feet(t), { n: nP(C, 14), s: t.s * 1.4 }); shake(tv(C, "shk"), 1000).catch(() => {}); await hitstop(tv(C, "stop"));
      for (let i = 0; i < C.L.length; i++) { const t = C.L[i], r = C.R[i]; if (r.hit) { gameNum(t, tv(C, "dmg") + (C.L.length > 1 ? 0 : 20), { element: "none" }); hitReact(t, "strong"); npcBar(t, 240, 180, 240); } else gameNum(t, 0, { kind: "miss" }); await wait(tv(C, "gap") * .3); }
      rumble(false); await wait(1100); } },
    { name: "The rift closes", run: async (C) => { C.riftOpen = 0; sfx("magic1", .35); fdim(0, 700).catch(() => {}); liftTo(WA(), 0, 400).catch(() => {}); lean(WA(), 0, 300).catch(() => {}); await wait(700); } },
  ] });

// ═════════ Magic Guard: from behind the guard, an enemy's spell is caught and shattered (the game shows "Negated" on its card).
def("magicguard", { status: "approved", who: "hina", boss: "rx", foes: 1, name: "Magic Guard", icon: "i_magicguard", tag: "Reaction · stop an enemy's spell (10 + its MP)",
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
def("predictable", { status: "approved", who: "zarg", boss: "lm", foes: 1, name: "Predictable!", icon: "i_predictable", tag: "Skill · one action type costs 20 MP more",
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
def("ironforest", { status: "approved", who: "blanche", boss: "wm3", foes: 1, name: "Iron Forest", icon: "i_ironforest", tag: "Strike · spear · half damage, one action type costs 10 MP more",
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

// ═════════ Mathemagic (Loremaster Heroic): before the spell, the field turns into a hologram of falling formulas (Matrix-style);
// the rain resolves into lines to every creature whose die matches (friend or foe), then the spell plays as usual.
// Round 2 (user: "a screen wide effect of like a mathematical formula hologram, similar to a matrix instead").
const MATH_GLYPHS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "−", "×", "÷", "=", "π", "Σ", "√", "∫", "∞", "Δ", "θ", "λ", "φ", "x²", "d6", "d8", "d10", "d12"];
const W3_HOLO = "120,255,210";
def("mathemagic", { status: "approved", who: "hina", boss: "lm", foes: 2, name: "Mathemagic", icon: "i_mathemagic", tag: "Before a spell · it reaches every matching die",
  changes: [{ id: "v2-matrix", re: "Can you do a screen wide effects of like mathamthical formula hologram, similar to like a amatrix instead", text: "Replaced: the whole screen becomes a hologram. Columns of math symbols and dice (d6 to d12) rain down in green-cyan, scan lines sweep, and a ring of formulas turns round the caster. The rain then resolves: streams of symbols run along lines to every matching creature, each gets a hologram ring and lights up, and the hologram folds away before the spell." }],
  intro: "The spell's single target becomes a formula. The whole field turns into a hologram of falling symbols; the formula solves itself, streams of symbols run to every creature whose die matches, friend or foe, and the spell then plays on all of them.",
  rules: "Plays before the spell's own animation (the stand-in spark after it). Who lights up is the game's count; here two foes and one ally.",
  tune: [T("rain", "Symbol rain (ms)", 1600, 700, 2600, 20), T("cols", "Columns of symbols", 34, 12, 60, 1), T("speed", "Fall speed (px/s)", 420, 150, 900, 10), T("solve", "Each match (ms)", 220, 80, 500, 10), T("dim", "Scene dim (%)", 65, 0, 90, 5), TP()],
  beats: [
    { name: "The hologram", note: "symbols rain over the whole screen, a ring of formulas round the caster", run: async (C) => { const a = WA(), ms = tv(C, "rain"), cols = nP(C, tv(C, "cols")), sp = tv(C, "speed") / 1000;
      fdim(tv(C, "dim") / 100, 400, "#001a14").catch(() => {}); sfx("magic3", .4); sfx("cursor", .3); C.holo = 1; const life = ms + 2400;
      // the rain: each column a stream of glyphs with a bright head
      for (let i = 0; i < cols; i++) { const x = (i + .5) * W / cols + rnd(-6, 6), y0 = rnd(-H, 0), len = Math.round(rnd(6, 14)), fs = rnd(13, 20), seed = Math.floor(rnd(0, 999)), v = sp * rnd(.7, 1.3);
        addP("screen", { x, y: y0, life, draw: (c, p, u) => { const tt = u * life, out = C.holo ? Math.min(1, tt / 300) : Math.max(0, 1 - (tt - C.holoOff) / 400); if (out <= 0) return; const head = p.y + tt * v;
          c.font = `${fs}px monospace`; c.textAlign = "center";
          for (let k = 0; k < len; k++) { const y = (head - k * fs * 1.1) % (H + 200); const g = MATH_GLYPHS[(seed + k * 7 + Math.floor(tt / 140)) % MATH_GLYPHS.length];
            c.fillStyle = k === 0 ? `rgba(230,255,245,${out})` : `rgba(${W3_HOLO},${out * (1 - k / len) * .85})`; c.fillText(g, p.x, y < -20 ? y + H + 200 : y); } } }); }
      // scan lines and a faint grid
      addP("screen", { x: 0, y: 0, life, draw: (c, p, u) => { const tt = u * life, out = C.holo ? Math.min(1, tt / 300) : Math.max(0, 1 - (tt - C.holoOff) / 400); if (out <= 0) return;
        c.strokeStyle = `rgba(${W3_HOLO},${.08 * out})`; c.lineWidth = 1; for (let x = 0; x < W; x += 56) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); } for (let y = 0; y < H; y += 56) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
        const sy = (tt * .5) % H; c.fillStyle = `rgba(${W3_HOLO},${.12 * out})`; c.fillRect(0, sy, W, 3); } });
      // a ring of formulas turning round the caster
      const o = { x: OX(a), y: OY(a) - hgt(a) * .5 };
      addP("hit", { x: o.x, y: o.y, life, draw: (c, p, u) => { const tt = u * life, out = C.holo ? Math.min(1, tt / 400) : Math.max(0, 1 - (tt - C.holoOff) / 400); if (out <= 0) return; const R = hgt(a) * .7;
        c.save(); c.translate(p.x, p.y); c.scale(1, .45); c.strokeStyle = `rgba(${W3_HOLO},${.7 * out})`; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(0, 0, R * .8, 0, Math.PI * 2); c.stroke();
        c.font = "16px monospace"; c.textAlign = "center"; c.fillStyle = `rgba(230,255,245,${out})`; for (let i = 0; i < 14; i++) { const an = i * Math.PI * 2 / 14 + tt / 900; c.fillText(MATH_GLYPHS[(i * 5) % MATH_GLYPHS.length], Math.cos(an) * R * .9, Math.sin(an) * R * .9 + 5); } c.restore(); } });
      flashActor(a, "#b8ffe8", 400).catch(() => {}); await wait(ms); } },
    { name: "Solved", gate: true, note: "streams of symbols run to every matching creature", run: async (C) => { const a = WA(); const list = foeList(); /* page: one ally matches too (the game: its own targets) */ if (!BB_PLAN && typeof ACT !== "undefined" && ACT.blanche) list.push(ACT.blanche);
      markGate(); sfx("decide", .45);
      for (const t of list) { sfx("key", .35); const h = hand(a), q = center(t);
        addP("hit", { x: h.x, y: h.y, life: 1100, draw: (c, p, u) => { const k = Math.min(1, u * 4) * (u > .75 ? (1 - u) / .25 : 1); c.strokeStyle = `rgba(${W3_HOLO},${.85 * k})`; c.lineWidth = 2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
          c.font = "15px monospace"; c.textAlign = "center"; for (let i = 0; i < 6; i++) { const f = (u * 1.8 + i / 6) % 1; c.fillStyle = `rgba(230,255,245,${k})`; c.fillText(MATH_GLYPHS[(i * 3 + Math.floor(u * 20)) % MATH_GLYPHS.length], lerp(p.x, q.x, f), lerp(p.y, q.y, f)); } } });
        ring(feet(t), { rgb: W3_HOLO, r0: 80, r1: 22, ms: 700, w: 3, s: t.s }); ring(feet(t), { rgb: W3_HOLO, r0: 22, r1: 90, ms: 700, w: 2, s: t.s }); flashActor(t, "#c8ffe9", 360).catch(() => {}); await wait(tv(C, "solve")); }
      await wait(500); C.holo = 0; C.holoOff = tv(C, "rain") + list.length * tv(C, "solve") + 500; fdim(0, 500).catch(() => {}); await wait(500); } },
  ] });

// ═════════ Triple Slash (Weaponmaster Heroic): with three daggers / swords, one run-up and one strike with each blade.
def("tripleslash", { status: "approved", who: "keren", boss: "wm3", foes: 1, name: "Triple Slash", icon: "i_tripleslash", tag: "Attack with three blades · three strikes, HR 0",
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
