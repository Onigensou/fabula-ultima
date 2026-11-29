// ═════════ Symbolist · the moves (host-neutral). symMark / symUnmark / symMarkPulse are the page's badge layer; in the game they
// are no-ops: the held mark is drawn by battle-director/brand-mark.js from the symbol's effect.
const PLACE_TUNE = [
  T("ssize", "Stamp glyph size (%)", 74, 50, 160, 2), TO("stampsnd", "Stamp sound", STAMP_SND, 0), T("stampv", "Stamp volume", .45, 0, 1, .05),
  TO("chime", "Magic chime on the stamp", CHIME_SND, 0), T("chimev", "Chime volume", .28, 0, 1, .05), T("shake", "Shake at the stamp (px, 0 = off)", 3, 0, 12, 1)];
const PAINT_TUNE = [
  T("swing", "Brush sweep size (%)", 78, 40, 160, 2), T("gsize", "Painted glyph size (%)", 84, 40, 160, 2), T("gx", "Painted glyph: in front (% of body height)", 112, 20, 200, 2), T("gy", "Painted glyph: height (% of body height)", 78, 20, 140, 2),
  T("rate", "Painting speed (%)", 125, 60, 220, 5), TO("sweepsnd", "Sweep sound", SWEEP_SND, 0), T("sweepv", "Sweep volume", .35, 0, 1, .05),
  TO("paintsnd", "Painting sound", PAINT_SND, 0), T("paintv", "Painting volume", .4, 0, 1, .05), T("dim", "Scene dim while painting (0 = off)", .28, 0, .8, .02)];

// the painter's sweep + the glyph painted in the air; resolves when the glyph gathers into its drop
async function paintInAir(C, k, rateMul = 1) {
  const a = WA(), r = tv(C, "rate") / 100 * rateMul, p = symAir(a, C); C.air = p;
  symStroke("swing", symPig(k), a, tv(C, "swing"), { rate: Math.max(1, r) }); snd(C, "sweepsnd", SWEEP_KEY, tv(C, "sweepv"));
  if (tv(C, "dim") > 0) fdim(tv(C, "dim"), 220, "#0a0812").catch(() => {});
  lean(a, -9 * a.baseFlip, 140).then(() => lean(a, 11 * a.baseFlip, 200, EASE.outCubic)).catch(() => {});
  await wait(260 / r);
  symGlyph("draw", k, p, a, tv(C, "gsize"), { rate: r }); snd(C, "paintsnd", PAINT_KEY, tv(C, "paintv"));
  // the painter's hand follows the strokes: short flicks of the body
  (async () => { for (let i = 0; i < 4; i++) { await slide(a, (i % 2 ? -5 : 6) * face(a), 170 / r, a.dy || 0); } await slide(a, 0, 140 / r, a.dy || 0); })().catch(() => {});
  await wait(1000 / r); sfx("skill1", .22); await wait(500 / r);
  lean(a, 0, 220, EASE.sine).catch(() => {});
}

def("inscribe", { status: "approved", boss: "core", name: "Symbolism · yourself or an ally", icon: "truth", tag: "Inventory action · 2 IP",
  intro: "Zarg whips a loaded brush round the body (white paint that takes the symbol's pigment), roughs the glyph in charcoal, then paints it stroke by stroke. It shines, gathers into one drop, flies to the bearer and slams on as a wet splat. The held mark stays.",
  rules: "Pick any of the 19 symbols and any bearer: same choreography, the glyph and its pigment change. Where a symbol has a choice (element, Species…) the action card shows it; the held mark carries it as a small chip.",
  tune: [TO("sym", "Symbol", SYM_OPTS, 3), TO("to", "Bearer", ["Zarg (yourself)", "Hina", "Keren", "Blanche"], 3), ...PAINT_TUNE, T("fly", "Drop flight (ms)", 380, 150, 900, 10), T("arc", "Drop arc (px)", 90, 0, 260, 5), ...PLACE_TUNE, T("tail", "Wait after (ms)", 700, 0, 1500, 50)],
  beats: [
    { name: "Namecard", run: async () => { namecard("Symbolism", "🖌️"); await wait(350); } },
    { name: "Sweep + paint", note: "brush sweep, charcoal under-drawing, strokes in order, shine, gathers", run: async (C) => { C.k = symKey(C); await paintInAir(C, C.k); } },
    { name: "Send", note: "the drop flies to the bearer", run: async (C) => { const t = symT([ACT.zarg, ACT.hina, ACT.keren, ACT.blanche][tv(C, "to")] || WA()); C.t = t; sfx("jump1", .25);
      await sendDrop(C.air, symChest(t), symRgb(C.k), t.s, { ms: tv(C, "fly"), arc: tv(C, "arc") }); } },
    { name: "Stamp", gate: true, note: "slams on, white frame, splat; the held mark appears", run: async (C) => { if (tv(C, "dim") > 0) fdim(0, 420).catch(() => {}); await symStamp(C, C.t, C.k); await wait(tv(C, "tail")); } },
  ] });

def("inscribe_shot", { status: "approved", boss: "core", name: "Symbolism · free attack", icon: "forbiddance", tag: "Inventory action · copies on every enemy hit",
  intro: "The same sweep, quicker. The drop goes onto the arrowhead, Zarg shoots, and the arrow bursts into paint on each enemy it hits: no damage number, a copy of the symbol on each. A miss splashes past and leaves no mark.",
  rules: "The free attack is a normal Accuracy Check with no damage, so the game still shows MISS. Multi comes from Barrage; each copy counts toward the limit. A melee weapon uses the same stamp on contact after its own step-in (round 2 if you want it shown).",
  tune: [TO("sym", "Symbol", SYM_OPTS, 1), TO("n", "Targets", ["One", "Two (Multi 2)"], 1), TO("res", "Second target", ["Hit", "Miss"], 0), ...PAINT_TUNE, T("ratex", "Extra painting speed for the shot (%)", 135, 80, 220, 5), T("aim", "Aim hold (ms)", 260, 0, 900, 20), T("fly", "Arrow flight (ms)", 260, 120, 700, 10), T("gap", "Gap between arrows (ms)", 160, 0, 600, 10), ...PLACE_TUNE, T("tail", "Wait after (ms)", 700, 0, 1500, 50)],
  beats: [
    { name: "Namecard", run: async () => { namecard("Symbolism", "🖌️"); await wait(350); } },
    { name: "Sweep + paint", note: "quicker", run: async (C) => { C.k = symKey(C); await paintInAir(C, C.k, tv(C, "ratex") / 100); } },
    { name: "Load the arrow", note: "the drop soaks into the arrowhead", run: async (C) => { const a = WA(); await sendDrop(C.air, hand(a), symRgb(C.k), a.s, { ms: 150, arc: 14 });
      for (let i = 0; i < 10; i++) paintFleck(hand(a).x, hand(a).y, symRgb(C.k), a.s); sfx("key", .3); if (tv(C, "dim") > 0) fdim(0, 420).catch(() => {}); await lean(a, -6 * a.baseFlip, 120); await wait(tv(C, "aim")); } },
    { name: "Shoot", gate: true, note: "arrow → splat on each enemy hit, no damage", run: async (C) => { const a = WA(), rgb = symRgb(C.k), list = [ACT.orc, ACT.orcB].slice(0, tv(C, "n") + 1);
      await Promise.all(list.map(async (t, i) => { await wait(i * tv(C, "gap")); const miss = i === 1 && tv(C, "res") === 1; sfx("shot1", .4); lean(a, 7 * a.baseFlip, 60).then(() => lean(a, 0, 240, EASE.sine)).catch(() => {});
        const c = symChest(t), to = miss ? { x: c.x - 150, y: c.y - 26 } : c;
        await fly(hand(a), to, { ms: tv(C, "fly"), ease: EASE.lin, draw: SHAPE.arrow(64 * a.s, rgb), trail: (x, y) => paintFleck(x, y, rgb, a.s * .7) });
        if (miss) { gameNum(t, 0, { kind: "miss" }); sfx("evade", .35); slide(t, 16, 90, 0).then(() => slide(t, 0, 180, 0)).catch(() => {}); return; }
        await symStamp(C, t, C.k); }));
      await wait(tv(C, "tail")); } },
  ] });

// ───────── the symbols at work
const PULSE = [T("psize", "Glyph pulse size (%)", 80, 40, 170, 2), TO("chime", "Chime", CHIME_SND, 0), T("chimev", "Chime volume", .3, 0, 1, .05)];
def("truth", { status: "approved", boss: "fire", name: "Symbol of Truth", icon: "truth", tag: "+2 to Accuracy and Magic Checks against the bearer",
  intro: "As an attack or offensive spell takes aim at the bearer, one circle of azure ink closes round them, four ticks snap in and the eye opens: seen. Then the attack plays as usual.",
  rules: "Plays once per action, at targeting. The +2 itself is on the action card; no text here. Two marked targets: both circles close together.",
  tune: [T("enso", "Ink circle size (%)", 100, 50, 160, 2), ...PULSE, T("lead", "Circle → attack (ms)", 820, 300, 1600, 20), TO("atk", "Show the attack after", ["On", "Off"], 0)],
  beats: [
    { name: "Seen", gate: true, note: "ink circle, ticks, the eye opens", run: async (C) => { const list = IN_GAME_SYM ? TARGETS.map((_, i) => moveTarget(i)) : [ACT.orc]; list.forEach((t) => { symMark(t, "truth"); symMarkPulse(t); symStroke("enso", "azure", t, tv(C, "enso")); }); sfx("twine", .35); await wait(340); markGate();
      list.forEach((t) => symGlyph("pulse", "truth", { x: OX(t), y: OY(t) - hgt(t) * .52 }, t, tv(C, "psize") * .75)); snd(C, "chime", CHIME_KEY, tv(C, "chimev")); await wait(tv(C, "lead") - 340); } },
    { name: "The attack", note: "Keren's, stand-in", run: async (C) => { if (tv(C, "atk") || IN_GAME_SYM) return; const a = ACT.keren, t = ACT.orc; await stepInFor(a, t); sfx("sword2", .38); slashSheet(center(t), -.42, { L: hgt(t), w: 28 * t.s, ms: 280 }); clip("006_slash_physical", center(t), { scale: t.s, z: 4000 }); gameNum(t, 31, { element: "physical" }); hitReact(t, "normal"); await wait(420); await goHome(a, 480, { hop: 14 }); await wait(250); } },
  ] });
def("forbiddance", { status: "approved", boss: "fire", name: "Symbol of Forbiddance", icon: "forbiddance", tag: "The forbidden action costs 20 HP and 20 MP first",
  intro: "The bearer starts the forbidden action. Two heavy vermilion strokes slash an X over them, a third bars it, the seal presses shut and bursts: HP and MP go, then the action happens anyway.",
  rules: "Plays before the bearer's action, every time. Numbers are the game's own (HP, then MP). If the loss drops the bearer to 0 HP, the defeat plays and the action does not.",
  tune: [T("cross", "Slashed seal size (%)", 92, 50, 170, 2), ...PULSE, T("press", "Strokes → press (ms)", 500, 500, 500, 1), T("shake", "Shake at the press (px)", 6, 0, 16, 1), T("hp", "HP lost, example", 20, 5, 20, 5), T("mp", "MP lost, example", 20, 5, 20, 5), T("after", "Hold after (ms)", 700, 200, 1500, 50), TO("act", "Show the action starting", ["On", "Off"], 0)],
  beats: [
    { name: "The bearer moves to act", run: async (C) => { const t = symT(ACT.orc); symMark(t, "forbiddance"); if (tv(C, "act")) return; await lean(t, -10 * t.baseFlip, 180); await slide(t, 22 * face(t), 140, 0); } },
    { name: "Forbidden", note: "two strokes, a bar, the press", run: async (C) => { const t = symT(ACT.orc); symMarkPulse(t); symStroke("cross", "vermilion", t, tv(C, "cross")); sfx("swingf", .4); await wait(150); sfx("swingf", .42, 1.1); await wait(150); sfx("slashL", .3); await wait(200); } },
    { name: "Press", gate: true, note: "burst, −HP, −MP", run: async (C) => { const t = symT(ACT.orc); markGate(); sfx("crack", .4); snd(C, "chime", CHIME_KEY, tv(C, "chimev") * .6); shake(tv(C, "shake"), 240).catch(() => {}); flash("#ffb090", .22, 30, 200).catch(() => {});
      if (!IN_GAME_SYM) { gameNum(t, tv(C, "hp"), { element: "untyped" }); hitReact(t, "strong"); npcBar(t, 240, 240 - tv(C, "hp"), 240); } await wait(160); if (!IN_GAME_SYM) gameNum(t, tv(C, "mp"), { resource: "mp" });
      await slide(t, 0, 200, 0); lean(t, 0, 260).catch(() => {}); await wait(tv(C, "after")); } },
  ] });
def("metamorphosis", { status: "approved", boss: "fire", name: "Symbol of Metamorphosis", icon: "metamorphosis", tag: "Enemies only · counts as the chosen Species",
  intro: "On placing: two violet ribbons wind up the body, in front and behind, close over the head, and the body flashes as something else for a beat. Its look does not change; the mark's chip shows the Species.",
  rules: "Plays right after the stamp. A short glyph pulse plays again whenever a Species effect (Bane Oils…) works because of it.",
  tune: [T("wash", "Ribbon size (%)", 104, 50, 170, 2), ...PULSE, T("flash", "Body flash (ms)", 620, 0, 1400, 20), T("after", "Hold after (ms)", 900, 200, 1600, 50)],
  beats: [
    { name: "Ribbons wind up", run: async (C) => { const t = symT(ACT.orc); symMark(t, "metamorphosis"); symStroke("wash", "violet", t, tv(C, "wash")); sfx("manto", .35); squash(t, .95, 1.05, 420, EASE.sine).catch(() => {}); await wait(700); } },
    { name: "Reads as another", gate: true, note: "flash, glyph pulse", run: async (C) => { const t = symT(ACT.orc); markGate(); symMarkPulse(t); if (tv(C, "flash") > 0) flashActor(t, "rgb(174,102,238)", tv(C, "flash")).catch(() => {}); symGlyph("pulse", "metamorphosis", symChest(t), t, tv(C, "psize")); snd(C, "chime", CHIME_KEY, tv(C, "chimev")); sfx("raise1", .25);
      squash(t, 1.1, .92, 80).then(() => squash(t, 1, 1, 300, EASE.sine)).catch(() => {}); await wait(tv(C, "after")); } },
  ] });
def("rebirth", { status: "approved", boss: "fire", name: "Symbol of Rebirth", icon: "rebirth", tag: "Destroyed at lethal damage · the bearer stays at 1 HP",
  intro: "The killing blow lands and the scene holds its breath. The glyph answers over the bearer, cracks apart, and gold strokes fan open like wings from the splash at the heart. The bearer stands at 1 HP; the mark is gone.",
  rules: "Plays after the bearer's player says yes at the prompt. The damage number shows first; the bearer never falls.",
  tune: [T("hold", "Breath after the blow (ms)", 420, 100, 1200, 20), ...PULSE, T("bloom", "Wings size (%)", 118, 60, 190, 2), T("dim", "Scene dim (0 = off)", .5, 0, .85, .05), T("wflash", "Screen flash peak", .35, 0, 1, .05), T("shake", "Shake at the bloom (px)", 5, 0, 16, 1), T("after", "Hold after (ms)", 1100, 300, 2200, 50), TO("buff", "Game heal beat at the bloom (051 + Powerup)", ["On", "Off"], 0)],
  beats: [
    { name: "The killing blow", note: "stand-in attack by the orc", run: async (C) => { const t = ACT.blanche, a = ACT.orc; symMark(t, "rebirth"); await lean(a, -14 * a.baseFlip, 140); lean(a, 10 * a.baseFlip, 90).then(() => lean(a, 0, 300)).catch(() => {}); clip("001_hit_physical", center(t), { scale: t.s * 1.2, z: 4000 }); sfx("hammer", .45); gameNum(t, 96, { element: "physical" }); hitReact(t, "strong"); shake(6, 200).catch(() => {});
      if (tv(C, "dim") > 0) fdim(tv(C, "dim"), 260, "#0c0804").catch(() => {}); await wait(tv(C, "hold")); } },
    { name: "The symbol answers", note: "pulse, then it cracks apart", run: async (C) => { const t = ACT.blanche; symMarkPulse(t); symGlyph("pulse", "rebirth", symChest(t), t, tv(C, "psize") * 1.05); snd(C, "chime", CHIME_KEY, tv(C, "chimev")); await wait(420); symUnmark(t); symGlyph("break", "rebirth", symChest(t), t, tv(C, "psize") * 1.05); await wait(160); sfx("crack", .4); await wait(90); } },
    { name: "Wings of paint", gate: true, note: "bloom, 1 HP", run: async (C) => { const t = ACT.blanche; symStroke("bloom", "gold", t, tv(C, "bloom")); await wait(200); markGate(); sfx("saint3", .4); sfx("splash", .3); if (tv(C, "wflash") > 0) flash("#fff0c0", tv(C, "wflash"), 40, 320).catch(() => {}); shake(tv(C, "shake"), 260).catch(() => {});
      flashActor(t, "#ffdc6c", 900).catch(() => {}); if (!tv(C, "buff")) buffBeat(t); liftTo(t, 16, 260).then(() => wait(340)).then(() => liftTo(t, 0, 360, EASE.sine)).catch(() => {}); twinkles(symChest(t), { n: 12, r: hgt(t) * .5, rgb: "255,220,108" });
      await wait(700); fdim(0, 500).catch(() => {}); await wait(Math.max(0, tv(C, "after") - 700)); } },
  ] });

def("destroy", { status: "approved", boss: "end", name: "A symbol is destroyed", icon: "rebirth", tag: "Replaced · over the limit · your choice · a death",
  intro: "The mark leaves the bearer's head, comes up full size, cracks white and falls apart in shards of wet paint. Short, so several can go at once. A replaced symbol breaks just before the new one stamps on.",
  tune: [TO("sym", "Symbol", ["Truth", "Forbiddance", "Metamorphosis", "Rebirth"], 1), TO("n", "Bearers at once", ["One", "Two"], 0), T("psize", "Glyph size (%)", 84, 40, 170, 2), T("crackv", "Crack volume", .35, 0, 1, .05), T("after", "Hold after (ms)", 900, 300, 1600, 50)],
  beats: [{ name: "Cracks apart", gate: true, run: async (C) => { const k = IN_GAME_SYM ? symKey(C) : ["truth", "forbiddance", "metamorphosis", "rebirth"][tv(C, "sym")], list = IN_GAME_SYM ? [moveCaster(), ...TARGETS.map((_, i) => moveTarget(i))] : [ACT.orc, ACT.orcB].slice(0, tv(C, "n") + 1); list.forEach((t) => symMark(t, k)); if (!IN_GAME_SYM) await wait(350);
    list.forEach((t) => { symUnmark(t); symGlyph("break", k, symChest(t), t, tv(C, "psize")); }); await wait(160); markGate(); sfx("crack", tv(C, "crackv")); await wait(tv(C, "after")); } }] });
