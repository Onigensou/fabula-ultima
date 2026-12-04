// ═════════ Chimerist (core class) · Spell Mimic + class skills — HOST-NEUTRAL (move-engine). Loads after core-martial head + takeover.
// Learn (the spell's essence pulled into the Chimerist along a double helix), the mimicked cast (a "chimeric echo" of the source
// creature rises behind the caster, then the monster's OWN animation plays from the Chimerist), Consume, Pathogenesis.
// No floating text: the Spell Mimic prompt, numbers and statuses are the game's own (the page imitates them).
Object.assign(GROUPS, { mimic: "Spell Mimic · learning", cast: "Spell Mimic · casting what you learned", cls: "Class skills", rule: "Rules to decide (no animation)" });
const CH_SPECIES = { beast: ["Beast", "232,170,80"], monster: ["Monster", "226,84,96"], plant: ["Plant", "118,206,92"] };
const CH_EL = { fire: ["Fire", "255,128,48"], bolt: ["Bolt", "140,196,255"], ice: ["Ice", "150,220,255"], poison: ["Poison", "170,110,220"], dark: ["Dark", "150,90,210"] };
const chEl = (C) => CH_EL[["fire", "bolt", "ice", "poison", "dark"][tv(C, "el")] || "fire"];
const chSp = (C) => CH_SPECIES[["beast", "monster", "plant"][tv(C, "sp")] || "beast"];
const chChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const chEye = (a) => ({ x: OX(a) + face(a) * wid(a) * .12, y: OY(a) - (a.lift || 0) - hgt(a) * .78 });
// the double helix: two strands winding round a body, drawn up then collapsing into the chest; returns stop()
function helix(a, { rgb = "232,170,80", rgb2 = "255,255,255", ms = 1600, turns = 3, r = .34, collapseAt = .7 } = {}) {
  const c0 = feet(a), H0 = hgt(a), R = wid(a) * r * 1.6;
  addP("hit", { x: c0.x, y: c0.y, life: ms, draw: (c, p, u) => {
    const grow = Math.min(1, u / .35), col = u > collapseAt ? 1 - (u - collapseAt) / (1 - collapseAt) : 1, top = H0 * 1.05 * grow;
    const cx = p.x, cy = p.y - (a.lift || 0), N = 40;
    for (const [ph, col2] of [[0, rgb], [Math.PI, rgb2]]) {
      c.strokeStyle = `rgba(${col2},${.85 * col})`; c.lineWidth = 3; c.beginPath();
      for (let i = 0; i <= N; i++) { const t = i / N, y = cy - t * top, an = t * turns * Math.PI * 2 + ph + u * 9; const x = cx + Math.cos(an) * R * col * (1 - t * .25);
        i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke(); }
    // rungs between the strands
    for (let i = 1; i < 12; i++) { const t = i / 12, y = cy - t * top, an = t * turns * Math.PI * 2 + u * 9, x1 = cx + Math.cos(an) * R * col * (1 - t * .25), x2 = cx + Math.cos(an + Math.PI) * R * col * (1 - t * .25);
      c.strokeStyle = `rgba(${rgb},${.35 * col})`; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x1, y); c.lineTo(x2, y); c.stroke(); }
    glow(c, cx, cy - H0 * .55, R * 1.2 * col, rgb, .18 * col); } });
}
// a species sigil (no letters): beast = three claw marks, monster = a horned eye, plant = a leaf
function sigil(c, x, y, s, kind, rgb, a = 1) { c.save(); c.translate(x, y); c.strokeStyle = `rgba(${rgb},${a})`; c.fillStyle = `rgba(${rgb},${a})`; c.lineWidth = Math.max(2, s * .1); c.lineCap = "round";
  c.beginPath(); c.arc(0, 0, s * .62, 0, Math.PI * 2); c.stroke();
  if (kind === 0) { for (const dx of [-.22, 0, .22]) { c.beginPath(); c.moveTo(dx * s - s * .1, -s * .32); c.quadraticCurveTo(dx * s + s * .1, 0, dx * s - s * .06, s * .34); c.stroke(); } }
  else if (kind === 1) { c.beginPath(); c.ellipse(0, s * .06, s * .3, s * .17, 0, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(0, s * .06, s * .08, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(-s * .2, -s * .1); c.lineTo(-s * .34, -s * .42); c.moveTo(s * .2, -s * .1); c.lineTo(s * .34, -s * .42); c.stroke(); }
  else { c.beginPath(); c.moveTo(0, s * .38); c.quadraticCurveTo(s * .42, 0, 0, -s * .38); c.quadraticCurveTo(-s * .42, 0, 0, s * .38); c.stroke(); c.beginPath(); c.moveTo(0, s * .38); c.lineTo(0, -s * .3); c.stroke(); }
  c.restore(); }
function sigilFlash(pt, s, kind, rgb, ms = 900) { addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => { const k = u < .15 ? u / .15 : 1 - (u - .15) / .85; glow(c, p.x, p.y, s * 1.1, rgb, .45 * k); sigil(c, p.x, p.y - u * s * .3, s * (1 + u * .25), kind, "255,255,255", k); sigil(c, p.x, p.y - u * s * .3, s * (1.08 + u * .25), kind, rgb, k * .7); } }); }
// motes of the spell's essence drawn from a point into the Chimerist along curved paths
// (staggered on the beat clock, wait(), not setTimeout: the game's dry run only records what the clock schedules)
function essence(from, to, rgb, n, ms, s = 1) { for (let i = 0; i < n; i++) { const d = rnd(0, ms * .45); wait(d).then(() => homing("hit", { x: from.x + rnd(-40, 40) * s, y: from.y + rnd(-30, 30) * s }, to, rgb, { ms: ms * .55, arc: 140 * s, r: rnd(3, 5.5) * s })).catch(() => {}); } }
// the chimeric echo: a ghost of the source creature rising behind the caster, facing the foes; returns the sprite
// Facing (round 3 note, fixed in the port): the ghost faces where the CASTER faces. Its art faces src.nativeDir unflipped
// (-1 = left, the battlers' convention, like oni.timeline's nativeDir), so flip = face(a) × nativeDir. The page had
// src.baseFlip × a.baseFlip, the monster's own enemy-side flip: it turned the ghost away from the foes.
function echoOf(src, a, { scale = 1, rgb = "232,170,80", behind = .55, opacity = .7 } = {}) {
  const x = OX(a) - face(a) * wid(a) * behind, y = OY(a) - (a.lift || 0) + 6, h = hgt(a) * 1.05 * scale;
  const e = sprite(M.sprites[src.id] || src.src, $("factors"), { x, y, h, flip: face(a) * (src.nativeDir || -1), opacity: 0, z: Math.round(OY(a)) - 2,
    filter: `brightness(1.6) sepia(1) saturate(4) hue-rotate(${rgbHue(rgb)}deg) drop-shadow(0 0 12px rgba(${rgb},.9))`, blend: "screen" });
  e.set({ oy: 30 }); tween(380, EASE.out, (t) => e.set({ opacity: opacity * t, oy: 30 * (1 - t) })).catch(() => {});
  return e; }
function rgbHue(rgb) { const [r, g, b] = rgb.split(",").map((v) => +v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx === mn) return 0; let h;
  if (mx === r) h = ((g - b) / (mx - mn)) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4; return Math.round(h * 60 - 38); }   // sepia sits near 38°
const angDeg = (p, q) => Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
// the monster's own animation, played from the caster (page: the Hellhound's JB2A cone / the Mana Ray's JB2A bolt)
async function monsterBreath(a, list, C) { const o = { x: OX(a) + face(a) * wid(a) * .32, y: OY(a) - hgt(a) * .5 }, cx = list.reduce((s, t) => s + center(t).x, 0) / list.length, cy = list.reduce((s, t) => s + center(t).y, 0) / list.length;
  // the clip opens on ~3 s of faint smoke (the game plays it from 0 too); "skip" starts it at the fire
  const d = Math.hypot(cx - o.x, cy - o.y) * 1.15, skip = tv(C, "skip") === 1; const k = clip("jb_cone_fire", o, { scale: d / (600 * .55), rot: angDeg(o, { x: cx, y: cy }) });
  if (k.el && skip) k.el.currentTime = 2.9; await wait(skip ? 0 : 2900); sfx("fire1", .6);
  await wait(tv(C, "breathHit")); return k; }
async function monsterBolt(a, t, C) { const o = { x: OX(a) + face(a) * wid(a) * .3, y: OY(a) - hgt(a) * .55 }, q = center(t), d = Math.hypot(q.x - o.x, q.y - o.y);
  sfx("thunder", .5); const k = clip("jb_bolt_blue", o, { scale: d / (4000 * .55) * 1.02, rot: angDeg(o, q), sy: 5 }); await wait(tv(C, "boltHit")); return k; }

// ───────── Spell Mimic · learning
def("learn", { boss: "mimic", who: "keren", foes: "hound2", name: "Spell Mimic · learning a spell", icon: "i_mimic", tag: "Reaction · you saw a creature cast it",
  intro: "Keren's view. The Hellhound breathes fire on the party (stand-in, the monster's own animation). Keren's eyes catch it, and the Spell Mimic prompt slides out of <b>her plate's drawer</b>, the same drawer as her commands and reactions (the game's own drawer-views.js, bundled as is). The portrait card turns into the spell: the Hellhound's numbers against yours. Learn rolls her INS + WLP check right in the drawer. On a pass, a double helix in the creature's colour winds up round her, the spell's last embers are pulled in along it, and it collapses into her chest with the species sigil. On a fail, the embers slip away and the spell goes to her Seen list.",
  rules: "The prompt only appears if the spell is learnable for her: right Species, not known yet, not stashed by a refund, not already declined this battle (guard). The GM's Battle Desk mirrors her drawer as it does for commands. At the limit, a pass asks which spell to forget (never before the roll, so a fail costs nothing). Learn animation on the Chimerist's client and the table's screen.",
  tune: [TO("guard", "Does Keren know it already?", ["No: prompt", "Yes: the guard skips the prompt"], 0), TO("lvl", "The Hellhound's level (Keren 48)", ["35 (ours, lower): DL 10", "52 (1-9 higher): DL 13", "62 (10-19 higher): DL 16", "70 (20+ higher): DL 19"], 0),
    TO("pick", "Keren's pick", ["Learn", "Not now"], 0), TO("roll", "The roll", ["Pass", "Fail", "Critical"], 0), TO("inv", "After a fail", ["Accept it", "Invoke Trait: reroll (1 FP)"], 0),
    TO("sp", "Species of the source", ["Beast (amber)", "Monster (crimson)", "Plant (green)"], 0), TO("el", "The spell's element (the motes)", ["Fire", "Bolt", "Ice", "Poison", "Dark"], 0), TO("cap", "Memory", ["Room left", "At the limit: forget one"], 0),
    T("look", "Eye glint hold (ms)", 380, 100, 900, 20), T("helix", "Helix wind-up (ms)", 1700, 800, 3000, 50), T("turns", "Helix turns", 3, 2, 5, 1), T("motes", "Essence motes", 26, 6, 60, 2), T("dim", "Scene dim (%)", 30, 0, 70, 2), T("tail", "Wait after (ms)", 500, 0, 1500, 50)],
  beats: [
    { name: "The eye", note: "Keren's gaze locks on the creature (not when the guard skips)", run: async (C) => { if (tv(C, "guard") === 1) { C.fail = "skip"; return; } const a = WA(), t = moveTarget(0), [, rgb] = chSp(C);
      sfx("stare", .45); fdim(tv(C, "dim") / 100, 360, "#06040a").catch(() => {}); lean(a, 5 * a.baseFlip, 200).catch(() => {});
      addP("hit", { x: chEye(a).x, y: chEye(a).y, life: tv(C, "look") + 200, draw: (c, p, u) => { const k = Math.sin(u * Math.PI); glow(c, p.x, p.y, 26 * a.s * k, rgb, .9); c.strokeStyle = `rgba(255,255,255,${k})`; c.lineWidth = 2; c.beginPath(); c.moveTo(p.x - 22 * a.s * k, p.y); c.lineTo(p.x + 22 * a.s * k, p.y); c.stroke(); } });
      ring(center(t), { rgb, r0: hgt(t) * .9, r1: hgt(t) * .3, ms: tv(C, "look") + 200, sy: .9, w: 3, layer: "hit", s: 1 });
      await wait(tv(C, "look")); } },
    { name: "Forget one", note: "only on a pass at the limit: the old sigil cracks", run: async (C) => { if (C.fail || tv(C, "cap") !== 1) return; const a = WA(), p = { x: OX(a), y: OY(a) - hgt(a) * 1.25 };
      sigilFlash(p, 26 * a.s, 2, CH_SPECIES.plant[1], 700); await wait(380); sfx("crack", .45); shards("hit", p, CH_SPECIES.plant[1], nP(C, 16), .55); await wait(300); } },
    { name: "Slips away", note: "only on a fail: the embers drift toward her, then scatter", run: async (C) => { if (!C.fail || C.fail === "skip") return; const a = WA(), t = moveTarget(0), [, erg] = chEl(C);
      sfx("wind4", .35); const c0 = center(t), c1 = chChest(a);
      for (let i = 0; i < nP(C, 18); i++) { const k = .35 + Math.random() * .25, mx = c0.x + (c1.x - c0.x) * k, my = c0.y + (c1.y - c0.y) * k;
        addP("hit", { x: mx + rnd(-30, 30), y: my + rnd(-30, 30), vx: rnd(-.25, .25), vy: rnd(-.3, -.05), life: rnd(700, 1100), r: rnd(3, 6) * a.s, draw: (c, p, u) => glow(c, p.x, p.y, p.r * 2.2, erg, .8 * (1 - u)) }); }
      lean(a, 0, 260).catch(() => {}); fdim(0, 600).catch(() => {}); await wait(1000); } },
    { name: "Helix + essence", note: "the strands wind up; the spell's motes are pulled in", run: async (C) => { if (C.fail) return; const a = WA(), t = moveTarget(0), [, rgb] = chSp(C), [, erg] = chEl(C), ms = tv(C, "helix");
      sfx("magic1", .4); sfx("absorb1", .45); helix(a, { rgb, rgb2: erg, ms: ms + 500, turns: tv(C, "turns"), collapseAt: ms / (ms + 500) });
      flashActor(a, `rgb(${rgb})`, ms).catch(() => {}); liftTo(a, 8 * a.s, ms * .6).catch(() => {});
      essence(center(t), chChest(a), erg, nP(C, tv(C, "motes")), ms * .85, a.s);
      for (const tt of foeList()) if (tt !== t) essence(center(tt), chChest(a), erg, nP(C, Math.round(tv(C, "motes") / 3)), ms * .85, a.s);
      await wait(ms); } },
    { name: "Imprint", gate: true, note: "the helix collapses into her chest, the species sigil flashes", run: async (C) => { if (C.fail) { markGate(); return; } const a = WA(), [, rgb] = chSp(C), k = tv(C, "sp");
      markGate(); sfx("saint5", .45); sfx("bell3", .35); flash(`rgb(${rgb})`, .18, 30, 260).catch(() => {});
      sigilFlash(chChest(a), 30 * a.s, k, rgb, 1100); ring(feet(a), { rgb, r0: 10, r1: 150, ms: 700, w: 5, s: a.s }); twinkles(chChest(a), { n: 14, r: 50 * a.s, rgb });
      squash(a, 1.06, .95, 80).then(() => squash(a, 1, 1, 260, EASE.sine)).catch(() => {}); liftTo(a, 0, 360).catch(() => {}); lean(a, 0, 260).catch(() => {});
      fdim(0, 500).catch(() => {}); await wait(tv(C, "tail")); } },
  ] });

// ───────── Spell Mimic · casting (the wrapper: echo first, then the monster's own animation from the Chimerist)
const ECHO_TUNE = [TO("echo", "Chimeric echo", ["On", "Off (the monster's animation only)"], 0), T("echoSize", "Echo size (%)", 115, 60, 180, 5), T("echoOp", "Echo opacity (%)", 62, 20, 100, 2),
  T("echoHold", "Echo hold before the spell (ms)", 520, 150, 1200, 20), T("roar", "Echo lunge (px)", 26, 0, 80, 2)];
async function echoIn(C, src, rgb) { const a = WA(); if (tv(C, "echo") === 1) { C.echo = null; return; }
  sfx("darkness1", .3); sfx("wind7", .3); C.echo = echoOf(src, a, { scale: tv(C, "echoSize") / 100, rgb, opacity: tv(C, "echoOp") / 100 });
  helix(a, { rgb, rgb2: "255,255,255", ms: tv(C, "echoHold") + 300, turns: 2, collapseAt: .8 });
  await wait(tv(C, "echoHold") * .6); const e = C.echo; tween(160, EASE.out, (t) => e.set({ ox: -face(a) * -tv(C, "roar") * t })).catch(() => {}); await wait(tv(C, "echoHold") * .4); }
async function echoOut(C) { const e = C.echo; if (!e) return; await tween(420, EASE.sine, (t) => e.set({ opacity: e.opacity * (1 - t), oy: -24 * t })); e.remove(); C.echo = null; }

def("cast_breath", { boss: "cast", who: "keren", foes: "hound2", name: "Flame Breath (learned from a Hellhound)", icon: "i_breath", tag: "Chimerist spell · Greater tier · 30 × T MP, up to three, Burn",
  intro: "Keren casts the Flame Breath she learned. A ghost of the Hellhound rises behind her in amber (the chimeric echo), lunges, and the breath leaves Keren's mouth: the Hellhound's own fire-cone animation, re-aimed from her. Numbers are your version's (HR + 35, like Hina's Glacies Finis), not the monster's (HR + 45, check + 5).",
  rules: "In the game: the echo is a new 0.9 s wrapper; the breath is the monster item's own animation_script, run with Keren as the caster. Spells whose animation can't run from a PC (dashes to a fixed spot, monster-only poses) fall back to a generic cast by element. Found while building this: the Hellhound's breath clip (JB2A) opens on about 3 s of faint smoke before the fire, in the game too. The 'Smoke lead-in' choice shows it skipped for Keren's copy.",
  tune: [...ECHO_TUNE, TO("skip", "Smoke lead-in of the clip", ["As the monster plays it (3 s)", "Skip it (start at the fire)"], 1), TO("res", "Result", RES_MULTI, 0), T("breathHit", "Breath → hit (ms)", 600, 200, 2000, 20), T("dmg", "Damage, example", 43, 1, 90, 1), T("tail", "Wait after (ms)", 900, 0, 2000, 50)],
  beats: [
    { name: "Namecard", run: async () => { namecard("Flame Breath", "🐾"); await wait(320); } },
    { name: "Chimeric echo", note: "the Hellhound's ghost rises behind Keren", run: async (C) => { await echoIn(C, ACT.hound, CH_SPECIES.beast[1]); } },
    { name: "The breath", gate: true, note: "the monster's own animation, from Keren", run: async (C) => { const a = WA(), L = foeList(); C.R = bbResults(C, L, true); lean(a, 7 * a.baseFlip, 140).catch(() => {});
      const k = await monsterBreath(a, L, C); markGate();
      L.forEach((t, i) => { const r = C.R[i]; if (!r || r.miss) { gameNum(t, 0, { kind: "miss" }); return; } gameNum(t, tv(C, "dmg") + (r.crit ? 10 : 0), { element: "fire", crit: r.crit }); hurt(t, "#ff8a4a").catch(() => {}); });
      echoOut(C).catch(() => {}); await k.done; lean(a, 0, 260).catch(() => {}); await wait(tv(C, "tail")); } },
  ] });

def("cast_stinger", { boss: "cast", who: "keren", foes: "ray", name: "Volt Stinger (learned from a Mana Ray)", icon: "i_stinger", tag: "Chimerist spell · Standard tier · 10 MP, one creature, Paralyzed",
  intro: "The same wrapper on a single-target spell: the Mana Ray's ghost in pale blue (it is a Beast, so amber trim on the helix), then the Mana Ray's own lightning bolt from Keren. Your version: 10 MP, HR + 15 Bolt and Paralyzed (the monster's: HR + 55, check + 8, against DEF).",
  rules: "The echo colour follows the source Species (Beast amber here); the spell's own colours come from its animation.",
  tune: [...ECHO_TUNE, TO("res", "Result", ["Hit", "Critical", "Miss"], 0), T("boltHit", "Bolt → hit (ms)", 260, 80, 900, 20), T("dmg", "Damage, example", 21, 1, 80, 1), T("tail", "Wait after (ms)", 900, 0, 2000, 50)],
  beats: [
    { name: "Namecard", run: async () => { namecard("Volt Stinger", "🐾"); await wait(320); } },
    { name: "Chimeric echo", note: "the Mana Ray's ghost", run: async (C) => { await echoIn(C, ACT.ray, CH_SPECIES.beast[1]); } },
    { name: "The bolt", gate: true, note: "the Mana Ray's own animation, from Keren", run: async (C) => { const a = WA(), t = ACT.hound, r = tv(C, "res"); lean(a, 6 * a.baseFlip, 120).catch(() => {});
      const k = await monsterBolt(a, t, C); markGate();
      if (r === 2) { gameNum(t, 0, { kind: "miss" }); sfx("evade", .35); } else { gameNum(t, tv(C, "dmg") + (r === 1 ? 10 : 0), { element: "bolt", crit: r === 1 }); hurt(t, "#9fd0ff").catch(() => {}); sparks(center(t), nP(C, 14), "160,210,255", .8); }
      echoOut(C).catch(() => {}); await k.done; lean(a, 0, 260).catch(() => {}); await wait(tv(C, "tail")); } },
  ] });

// ───────── Class skills
def("consume", { boss: "cls", who: "keren", foes: "hound2", name: "Consume", icon: "i_consume", tag: "Passive · SL 1-5 · after spell damage with an arcane, dagger or flail weapon: recover SL × 2 MP",
  intro: "After the spell's damage (here: Flame Breath on two Hellhounds), thin blue threads of mana are drawn out of every creature that took damage and sink into Keren's weapon hand. The game draws the +MP number. Keren already has Consume SL 5: this only adds the animation, no rule change.",
  rules: "Plays once per spell, after its numbers, from every damaged creature at the same time. Short on purpose (it fires a lot).",
  tune: [T("threads", "Threads per creature", 3, 1, 6, 1), T("pull", "Pull time (ms)", 620, 250, 1200, 20), T("mp", "MP back, example (SL × 2)", 10, 2, 10, 2), T("tail", "Wait after (ms)", 500, 0, 1500, 50)],
  beats: [
    { name: "Stand-in · the spell hits", note: "not part of the animation", run: async (C) => { for (const t of foeList()) { hurt(t, "#ff8a4a").catch(() => {}); gameNum(t, 22, { element: "fire" }); } await wait(600); } },
    { name: "Threads", note: "mana drawn out of each damaged creature", run: async (C) => { const a = WA(), h = hand(a); sfx("absorb1", .45);
      for (const t of foeList()) for (let i = 0; i < tv(C, "threads"); i++) wait(i * 70).then(() => homing("hit", center(t), h, "90,170,255", { ms: tv(C, "pull"), arc: 90, r: 4 })).catch(() => {});
      await wait(tv(C, "pull") + 120); } },
    { name: "Into the hand", gate: true, note: "a small blue flare; +MP (game)", run: async (C) => { const a = WA(); markGate(); sfx("heal2", .3); flashActor(a, "#7fc4ff", 320).catch(() => {});
      ring(hand(a), { rgb: "90,170,255", r0: 6, r1: 46 * a.s, ms: 380, sy: 1, w: 3, layer: "hit", s: 1 }); gameNum(a, tv(C, "mp"), { kind: "gain", resource: "mp" }); await wait(tv(C, "tail")); } },
  ] });

def("pathogenesis", { boss: "cls", who: "keren", foes: "hound2", name: "Pathogenesis", icon: "i_patho", tag: "Passive · SL 1 · your Chimerist spell poisons creatures of the Species you learned it from",
  intro: "Keren's Flame Breath (learned from a Hellhound) hits two Hellhounds: both are Beasts, so both catch the sickness. A sickly spore cloud blooms out of each, its rim in the species colour, and the game adds Poisoned (its own status cue). A creature of another Species gets no cloud.",
  rules: "Already automated for Beast / Monster / Plant; the plan extends it to the four Chimeric Mastery Species. Plays after the spell's numbers, before Consume.",
  tune: [TO("which", "Who matches", ["Both Hellhounds", "Only the first"], 0), T("puff", "Spore cloud size (%)", 100, 50, 180, 5), T("motes", "Spores", 22, 6, 50, 2), T("tail", "Wait after (ms)", 600, 0, 1500, 50)],
  beats: [
    { name: "Stand-in · the spell hits", note: "not part of the animation", run: async (C) => { for (const t of foeList()) { hurt(t, "#ff8a4a").catch(() => {}); gameNum(t, 22, { element: "fire" }); } await wait(600); } },
    { name: "Spores", gate: true, note: "a spore cloud on every creature of the matching Species", run: async (C) => { markGate(); sfx("darkness3", .3); sfx("poison", .45);
      const L = foeList().slice(0, tv(C, "which") === 1 ? 1 : 9), sz = tv(C, "puff") / 100;
      for (const t of L) { const c0 = center(t); flashActor(t, "#b47ae6", 420).catch(() => {});
        addP("hit", { x: c0.x, y: c0.y, life: 1100, draw: (c, p, u) => { const k = Math.sin(Math.min(1, u * 1.4) * Math.PI); glow(c, p.x, p.y, hgt(t) * .6 * sz * (0.6 + u * .6), "150,90,200", .75 * k); glow(c, p.x, p.y, hgt(t) * .32 * sz, "150,200,90", .45 * k); } });
        for (let i = 0; i < nP(C, tv(C, "motes")); i++) addP("hit", { x: c0.x + rnd(-20, 20), y: c0.y + rnd(-20, 20), vx: rnd(-.12, .12), vy: rnd(-.16, -.02), life: rnd(700, 1200), r: rnd(3, 7) * t.s * sz,
          draw: (c, p, u) => glow(c, p.x, p.y, p.r * 2.2, i % 3 ? "150,200,90" : "170,110,220", .8 * (1 - u)) }); }
      await wait(900 + tv(C, "tail")); } },
  ] });

// ───────── Rules to decide: one card each (the sheet shows the rule; nothing plays)
// odds of an INS d12 + WLP d10 check (Keren) reaching a DL; a critical (doubles of 6+) always passes
const mmOddsR = (dl) => { let n = 0; for (let a = 1; a <= 12; a++) for (let b = 1; b <= 10; b++) if (a + b >= dl || (a === b && a >= 6)) n++; return Math.round(n / 120 * 100); };
const RULE = (key, name, tag, intro, rules) => def(key, { boss: "rule", who: "keren", foes: "hound2", name, icon: "i_rule", tag, intro, rules, tune: [], beats: [{ name: "Read the rule on the sheet", run: async () => { await wait(200); } }] });
const TIERS_HTML = `<table class="ch-t"><tr><th>The monster's spell</th><th>Your version</th><th>Same as</th></tr>
<tr><td>One creature, 5 MP or less</td><td><b>Lesser</b> · 5 MP · HR + 10</td><td>book Breath</td></tr>
<tr><td>One creature, 6–15 MP</td><td><b>Standard</b> · 10 MP · HR + 15</td><td>Fulgur / Cursed Breath on one</td></tr>
<tr><td>One creature, 16 MP or more</td><td><b>Greater</b> · 20 MP · HR + 25</td><td>Hina's Iceberg</td></tr>
<tr><td>Up to three, 15 MP or less</td><td><b>Standard</b> · 10 × T MP · HR + 15</td><td>Hina's Glacies</td></tr>
<tr><td>Up to three, 16 MP or more</td><td><b>Greater</b> · 30 × T MP · HR + 35</td><td>Hina's Glacies Finis</td></tr>
<tr><td>Every enemy</td><td><b>Ultimate</b> · 40 MP · HR + 20 each</td><td>below Volcano (40 to all)</td></tr>
<tr><td>Status only</td><td><b>Curse</b> · 10 MP (× T if it hits several) · its status</td><td>book Curse</td></tr></table>`;
RULE("r_tiers", "Rule 1 · Mimic Tiers (re-pricing)", "Recommended · the main balance fix",
  `<b>Your copy keeps the spell, not the monster's numbers.</b> Name, element, targets, its animation and ONE status rider stay. Damage, MP and check come from this table, by the monster spell's MP cost and targets:${TIERS_HTML}
  Dropped from the copy: the monster's check bonus (63 of our 172 monster spells carry +1 to +9), DEF targeting (yours always goes against MDEF), level damage bonus, and any formula that reads the caster (MP-scaled, HP-scaled, Burn charges, summons). Check = your Spell Mimic attributes (INS + WLP or MIG + WLP). Powerful Spell still adds to it like any spell.`,
  `Why: in the core book a mimicked spell is worth a PC spell (NPC HR + 15 for 10 MP = Fulgur on one), because NPC spells are printed with only a +5/+10 level bonus. Ours are not: at level 40+ our monster spells median HR + 40 (core book: HR + 25), so 1.6× the book; 1.25× at 20-39; equal below 20. Straight copies would out-damage everything the party has (best PC: + 35 at 30 × T). Our 59 damaging learnable spells: monster median + 30 → yours + 20. Examples: Condemn (Fafnir, 20 MP, + 100) → Greater, 20 MP, HR + 25 Dark · Volt Stinger (+ 55, Paralyzed) → Standard, 10 MP, HR + 15 Bolt, Paralyzed · Hellfire (every enemy, + 48) → Ultimate.`);
RULE("r_spell", "Rule 2 · What can be learned: the Learnable flag", "Round 2 · your idea, approved direction",
  `Book: only spells (<i>"see a creature ... cast a spell"</i>). With a flag we choose per action, so Spells <b>and</b> Skills can be learnable. Every monster action gets one field, <b>Mimic</b>: <b>Auto</b> (default) · <b>Learnable</b> · <b>Not learnable</b>, plus an optional <b>Mimic profile</b> (your version: tier, cost, damage, status, text) for hand-made copies.
  <table class="ch-t"><tr><th>Auto means</th><th>Result</th></tr>
  <tr><td>A Spell with damage, from an eligible Species</td><td>Learnable, priced by the Mimic Tiers</td></tr>
  <tr><td>A Spell with no damage (heal, buff, status)</td><td>Learnable only once it has a profile; until then flagged "needs a profile"</td></tr>
  <tr><td>A Skill or Attack</td><td>Not learnable (set Learnable to opt in, e.g. Volt Stinger)</td></tr>
  <tr><td>Eligible Species</td><td>Beast, Monster, Plant; + the Chimeric Mastery pairs; Humanoid never</td></tr></table>
  You never have to remember it: Auto covers new monsters, and I set the flag on every monster I author and list it in the review ("Learnable: Flame Breath (Greater) · Tail Sweep no").`,
  `Data: one select field + one profile field on the monster's own action items (monster actions only exist embedded in monsters; the same spell on several monsters is kept in step by name). A monster audit lists every action whose Auto answer is unclear, so nothing slips.`);
RULE("r_learn", "Rule 3 · Learning: the check, the guard, no lost chances", "Round 2 · your check + the revised guard",
  `When a learnable spell resolves in battle and the Chimerist can see it, the prompt slides out of the <b>Chimerist's plate drawer</b> (see the learn entry): your version of the spell, <b>Learn</b> or <b>Not now</b>. Learn rolls <b>【INS + WLP】</b> against a DL set by the creature's level:
  <table class="ch-t"><tr><th>Creature vs Chimerist</th><th>DL</th><th>Keren (d12 + d10)</th></tr><tr><td>Same level or lower</td><td>10</td><td>${mmOddsR(10)}%</td></tr><tr><td>1-9 levels higher</td><td>13</td><td>${mmOddsR(13)}%</td></tr><tr><td>10-19 higher</td><td>16</td><td>${mmOddsR(16)}%</td></tr><tr><td>20+ higher</td><td>19</td><td>${mmOddsR(19)}%</td></tr></table>
  A critical always learns; Fabula Points can reroll as on any check. At the limit, a pass asks what to forget. <b>Guard (no prompt):</b> already known · stashed by a refund · not learnable · the same spell again in the same round · declined with Not now this battle. <b>A fail does not lock it:</b> the next cast of that spell (a later round) prompts again. <b>Nothing is lost for good:</b> every learnable spell seen but not learned (failed, declined, KO'd) goes to <b>Seen</b>; at each camp or inn rest the Chimerist may roll once per Seen spell, same DL. So a boss's once-per-fight spell stays learnable after the fight.`,
  `<b>Built on the Check Requester</b> (check-requester/cr-api.js), drawn in the drawer instead of its full-screen overlay: its dice, verdict and invokes (Trait: pick a die to reroll · Bond · Divination · Lucky Seven, each once, none on a critical), its checkResolved hook and its "creature performs a check" reactions, so check-triggered skills fire as on any check. The host starts it from the spell's RESOLVE, like save checks, so it runs once. <b>Who sees it:</b> the GM's Battle Desk mirrors the drawer by itself. Allies don't get drawers mirrored (ally watch only runs on your own turn), so the build adds a spectator view: Keren's compact card on their screens shows the two dice, the DL and the verdict live. The engine already records "the party saw this" (Monster Encyclopedia witnessedActions); 24 monster spells are missing from the lists it reads (Nidhogg x3, Soul Fragment x5…) and get fixed.`);
RULE("r_status", "Rule 4 · Status riders", "Recommended",
  `Your copy keeps <b>one</b> status from the original, with the original's chance (Volt Stinger: Paralyzed). A spell that names two statuses keeps both only at the Curse tier (book Curse XL). Fafnir's Torment (all six basic statuses) becomes a Curse with one status of your choice when you learn it.`,
  `Final Fantasy precedent: Bad Breath went from 7 statuses (FFTA) to 3 (FFTA2) because stacking statuses broke it.`);
RULE("r_ult", "Rule 5 · Ultimate tier counts double", "Recommended",
  `An every-enemy spell (Ultimate: 40 MP, HR + 20 each) takes <b>2</b> of your memory slots. Nothing else changes. 20 learnable spells hit every enemy today (Hellfire, Flame Breath groups, Wyrmbreath…).`,
  `Book: no PC damage spell hits every enemy below a Heroic, and every heritage that teaches a PC an NPC spell bans Devastation. A slot cost (Final Fantasy XI's set points, light) keeps them in reach without a new resource.`);
RULE("r_hand", "Rule 6 · Hand-made copies and 'not learnable'", "Recommended",
  `56 of the 115 learnable spells have no damage (heals, buffs, Charm, Petrify, Shatter, Death Gaze…). Each gets a short <b>mimic profile</b> written by us (a PC version) or a <b>Not learnable</b> flag. Defaults: boss gimmicks and story mechanics not learnable (Soul Fragment echoes, Lance of Ruin, Ruinous Breath, Shatter, Searing Brand, Funeral Pyre, Storm Calm, Soul Sever); instant-kill or %-HP moves are learnable and <b>work on elites too</b>, unless that monster is flagged immune (bosses keep their usual immunities). Death Gaze, Gravis Alta.`,
  `The per-spell list ships as its own review page before the build.`);
RULE("r_anim", "Rule 7 · Which animation plays", "Recommended",
  `The learned spell plays the <b>monster's own animation</b> from the Chimerist, after a 0.9 s chimeric echo (see the two cast entries). A spell whose animation can't run from a PC (dashes to a fixed spot, monster-only poses, no animation: 24 of 115) uses a generic cast by element.`,
  `Every monster animation gets a PC check during the build (runner, real caster swap).`);
RULE("r_nut", "Rule 8 · Forget me Nut and level refunds", "Recommended · uses the level-up rollback as it is",
  `<b>Refund a Spell Mimic level (1 Forget me Nut, as any skill level):</b> your limit drops by 1. If you now hold more spells than the limit, the refund asks which spell(s) go, exactly as many as needed (the same "a level gives back what it granted" rule as Symbolism). They are <b>stashed, not deleted</b>, and come back when you buy the level again (the existing level-up stash), so a refund-and-rebuy cycle never gains or loses a spell.<br>
  <b>Refund Spell Mimic to 0:</b> every learned spell goes to the stash and your attribute choice (INS + WLP or MIG + WLP) can be picked again on re-take.<br>
  <b>Unlearn Chimeric Mastery (1 nut, as any Heroic):</b> limit −2, and spells of its two Species go to the stash too (you can no longer hold them).<br>
  <b>No nut for the book's swap:</b> forgetting a spell at the learn prompt is free; the forgotten spell goes back to the Seen list (Rule 3).`,
  `The sandbox under the move sheet lets you try it: Refund / Buy back a level, nuts counted.`);
RULE("r_other", "Rule 9 · The other Chimerist skills", "Recommended",
  `<b>Consume</b> (automated, Keren SL 5): add the animation only. <b>Pathogenesis</b> (automated): add the animation; extend to the 4 Chimeric Mastery Species. <b>Chimeric Mastery</b> (no automation): Species unlock + limit +2, a 2-Species picker at level-up, takeable twice. <b>Fast Ritual</b> (no automation, shared by 5 classes): Ritual Clock −2 sections, minimum 4, in the ritual system. <b>Ritual Chimerism</b>: already code-backed. <b>Magic Guard</b>, <b>Powerful Spell</b>: done; the Chimerist class-sheet copy of Magic Guard gets the approved animation. <b>Feral Speech</b>: stays narrative (talking to beasts is the GM's scene). <b>Camera Obscura</b> (arcane weapon in the world): its Study 13+ quality becomes "learn one of its spells" through the same prompt.`,
  `No animation for passives that only change numbers (Chimeric Mastery, Fast Ritual, Powerful Spell).`);
