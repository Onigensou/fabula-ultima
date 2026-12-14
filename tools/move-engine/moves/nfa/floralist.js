// ═════════ Floralist (Natural Fantasy Atlas) — the garden and its magiseeds. Loads after head.js. HOST-NEUTRAL (move-engine).
// The garden lives at Hina's feet: a sprout in the seed's colour that grows with the Growth Clock (4 sizes, Decision 8),
// and a 4-segment Clock ring on the ground. Every seed take opens on the sprout (it pulses), then the seed's own beat.
// No text, no cut-ins: numbers and status icons are the game's own.
// the game's take (variant JSON): { seed: "s-chrys"…, t: 0-4, el: "fire"…, n: targets, st: "shaken"…, opt: 0|1 }
const FL_SEEDS = {
  "s-narc": { n: "Arctic Narcissus", rgb: "170,220,255", kind: "res", els: ["earth", "ice"] },
  "s-chrys": { n: "Blazing Chrysanthemum", rgb: "255,140,60", kind: "type", els: ["earth", "fire"] },
  "s-dahlia": { n: "Desert Dahlia", rgb: "255,184,100", kind: "res", els: ["air", "fire"] },
  "s-ginkgo": { n: "Golden Ginkgo", rgb: "255,214,80", kind: "heal", heal: "mp", cure: "dazed, enraged, shaken" },
  "s-aspho": { n: "Grave Asphodel", rgb: "186,146,255", kind: "status", st: "shaken", el: "dark" },
  "s-iris": { n: "Hermit Iris", rgb: "146,168,255", kind: "iris" },
  "s-hook": { n: "Hookleaf Nightshade", rgb: "166,106,214", kind: "hook" },
  "s-haw": { n: "Horned Hawthorn", rgb: "220,140,186", kind: "res", els: ["dark", "poison"] },
  "s-magn": { n: "Lunar Magnolia", rgb: "232,238,255", kind: "type", els: ["ice", "light"] },
  "s-lotus": { n: "Ocean Lotus", rgb: "96,204,216", kind: "boost", im: ["dazed", "slow"], at: "DEX · INS" },
  "s-gaz": { n: "Pilgrim Gazalia", rgb: "255,160,200", kind: "gaz" },
  "s-dand": { n: "Prancing Dandelion", rgb: "246,240,110", kind: "type", els: ["air", "bolt"] },
  "s-prot": { n: "Regal Protea", rgb: "255,112,112", kind: "boost", im: ["shaken", "weak"], at: "MIG · WLP" },
  "s-lily": { n: "Remedy Lily", rgb: "146,228,156", kind: "heal", heal: "hp", cure: "poisoned, slow, weak" },
  "s-rose": { n: "Serrated Rose", rgb: "226,82,108", kind: "status", st: "slow", el: "physical" },
  "s-strel": { n: "Silver Strelitzia", rgb: "216,222,232", kind: "res", els: ["bolt", "light"] },
  "s-peony": { n: "Star Peony", rgb: "255,226,140", kind: "status", st: "dazed", el: "light" },
  "s-orch": { n: "Striped Orchid", rgb: "198,140,255", kind: "status", st: "weak", el: "poison" },
  "s-ward": { n: "Wardwattle", rgb: "158,180,106", kind: "ward" },
  "s-carn": { n: "Wrathful Carnation", rgb: "255,212,64", kind: "carn" } };
const FL_IDS = Object.keys(FL_SEEDS);
const FL_STEM = "92,160,72", FL_LEAF = "120,196,92", FL_SOIL = "120,92,62";
const FLO = () => WA();
const flFoe = (i = 0) => (NF_PAGE ? foeList()[i] : moveTarget(i)) || foeList()[0];
// which seed a take plays: the game names it; the page uses the take's own seed list (ids) + slider
const flSeed = (C, ids) => { if (NF_GV && NF_GV.seed && FL_SEEDS[NF_GV.seed]) return NF_GV.seed; return ids[tv(C, "seed")] || ids[0]; };
const flT = (C) => Math.max(0, Math.min(4, nfG(C, "t")));
const flGround = (a) => ({ x: OX(a) - face(a) * wid(a) * .36, y: OY(a) + 4 * a.s });

// ── the sprout: stem + two leaves + a bud that opens at stage 3-4. G = { st, rgb, pulse, bramble } is live state (tweens set it)
function flSprout(a, G, life) {
  const b = flGround(a);
  addP("field", { x: b.x, y: b.y, life, draw: (c, p, u) => {
    const s = a.s * 1.5, st = Math.max(0, G.st), h = (8 + st * 10) * s, fade = G.gone != null ? Math.max(0, 1 - G.gone) : 1; if (fade <= 0) return;
    c.save(); c.globalAlpha = fade; c.translate(p.x, p.y);
    c.fillStyle = `rgba(${FL_SOIL},.85)`; c.beginPath(); c.ellipse(0, 0, 14 * s, 4.5 * s, 0, 0, Math.PI * 2); c.fill();
    const sway = Math.sin(u * life / 380) * 1.6 * s, tx = sway, ty = -h;
    c.strokeStyle = `rgb(${FL_STEM})`; c.lineWidth = Math.max(1.6, 2.6 * s); c.lineCap = "round"; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-3 * s, -h * .5, tx, ty); c.stroke();
    const leaf = (k, dir) => { const ly = -h * k, lx = sway * k, L = (5 + st * 2.6) * s; c.fillStyle = `rgb(${FL_LEAF})`; c.beginPath(); c.moveTo(lx, ly); c.quadraticCurveTo(lx + dir * L * .6, ly - L * .55, lx + dir * L, ly - L * .1); c.quadraticCurveTo(lx + dir * L * .5, ly + L * .2, lx, ly); c.fill(); };
    if (st > .3) leaf(.35, -1); if (st > .9) leaf(.55, 1);
    if (G.bramble) { c.strokeStyle = "rgba(110,74,48,.95)"; c.lineWidth = 1.6 * s; for (let i = 0; i < 4; i++) { const yy = -h * (.2 + i * .18); c.beginPath(); c.moveTo(-4 * s, yy); c.lineTo(-8 * s, yy - 3 * s); c.moveTo(4 * s, yy - 4 * s); c.lineTo(8 * s, yy - 7 * s); c.stroke(); } }
    const open = Math.max(0, Math.min(1, (st - 2) / 2)), R = (3.5 + st * 1.4) * s * (1 + (G.pulse || 0) * .35);
    glow(c, tx, ty, R * 3.2, G.rgb, .25 + (G.pulse || 0) * .5);
    if (open <= 0) { c.fillStyle = `rgb(${G.rgb})`; c.beginPath(); c.ellipse(tx, ty, R * .7, R, 0, 0, Math.PI * 2); c.fill(); }
    else { for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2 + u * .5, pr = R * (.8 + open * .9); c.fillStyle = `rgba(${G.rgb},.95)`; c.beginPath(); c.ellipse(tx + Math.cos(an) * pr * .55, ty + Math.sin(an) * pr * .38, pr * .55, pr * .3, an, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = "rgb(255,236,150)"; c.beginPath(); c.arc(tx, ty, R * .42, 0, Math.PI * 2); c.fill(); }
    c.restore(); } });
}
// ── the Growth Clock on the ground: 4 arc segments around the sprout, filled ones in the seed colour
function flClock(a, G, life) {
  const b = flGround(a);
  addP("ground", { x: b.x, y: b.y, life, draw: (c, p) => {
    const s = a.s * 1.4, R = 30 * s, fade = G.gone != null ? Math.max(0, 1 - G.gone) : 1; if (fade <= 0) return;
    for (let i = 0; i < 4; i++) { const a0 = -Math.PI / 2 + i * Math.PI / 2 + .12, a1 = a0 + Math.PI / 2 - .24, f = Math.max(0, Math.min(1, G.t - i));
      c.lineWidth = 4 * s; c.strokeStyle = `rgba(255,255,255,${.18 * fade})`; c.beginPath(); c.ellipse(p.x, p.y, R, R * .34, 0, a0, a1); c.stroke();
      if (f > 0) { c.strokeStyle = `rgba(${G.rgb},${.95 * fade})`; c.lineWidth = (4 + (G.flash === i ? 3 : 0)) * s; c.beginPath(); c.ellipse(p.x, p.y, R, R * .34, 0, a0, a0 + (a1 - a0) * f); c.stroke();
        if (G.flash === i) glow(c, p.x + Math.cos(a1) * R, p.y + Math.sin(a1) * R * .34, 16 * s, G.rgb, .9 * fade); } }
  } });
}
// the garden as it stands when a take opens (sprout + Clock), live for `life` ms
function flGarden(C, id, t, life = 6000) { const G = { st: t, t, rgb: FL_SEEDS[id].rgb, pulse: 0, gone: null, flash: -1, bramble: !!C.bramble }; flSprout(FLO(), G, life); flClock(FLO(), G, life); C.G = G; return G; }
// the sprout pulses (every seed take opens with it): glow swell + pollen + a small bell-free chime
async function flPulse(C, ms = 320, { snd = true } = {}) {
  const G = C.G, a = FLO(), b = flGround(a); if (snd) sfx("BattleCursor_2", .22);
  await tween(ms, EASE.lin, (u) => { G.pulse = Math.sin(u * Math.PI); }); G.pulse = 0;
  nfPollen({ x: b.x, y: b.y - (8 + G.st * 10) * a.s }, 8, G.rgb, { s: a.s, r: 16 });
}
// a stream of petals from the bloom to a point (the seed "reaching out")
async function flStream(from, to, rgb, ms, { n = 12, s = 1 } = {}) {
  for (let i = 0; i < n; i++) { const d = i * ms / n * .55; (async () => { await wait(d); homing("hit", from, { x: to.x + rnd(-14, 14) * s, y: to.y + rnd(-14, 14) * s }, rgb, { ms: ms * .6, arc: rnd(40, 110), r: 4 * s }); })().catch(() => {}); }
  await wait(ms);
}
const flBloomPt = (a, G) => { const b = flGround(a); return { x: b.x, y: b.y - (8 + G.st * 10) * a.s * 1.5 }; };
const flSeedTune = (ids, def = 0) => TO("seed", "Seed", ids.map((i) => FL_SEEDS[i].n), def);
const flTTune = (lo, hi, d) => T("t", "Growth Clock sections (T)", d, lo, hi, 1);
const flCast = async (a, ms = 260) => { sfx("SE_footstamp2", .25); await lean(a, -6 * a.baseFlip, ms * .5); lean(a, 0, ms * .5).catch(() => {}); };

// ───────── Chloromancy: plant
def("fl_plant", { status: "approved", changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"Planting now plays BattleCursor_2 (with the grass footstep) instead of Flower."}], who: "hina", boss: "flo", foes: 1, name: "Chloromancy · plant", icon: "ic_chrolomancy", tag: "Action · 20 MP · an empty garden",
  intro: "Hina cups a seed, breathes on it, and flicks it to the ground at her heel. The soil bursts, the seed sprouts in its own colour and the empty Growth Clock draws itself round it. With Battle Gardening she then makes her free attack (the game's own attack animation).",
  rules: "The ◆ beat is the plant: the game sets the garden there. The sprout and its Clock stay at her feet for the whole fight (they grow with each turn end).",
  tune: [flSeedTune(FL_IDS, 1), TO("bg", "Battle Gardening follow-up", ["None", "Free attack (stand-in)"], 1), T("cup", "Seed glows in her hand (ms)", 380, 150, 900, 10), T("toss", "Seed flight (ms)", 320, 150, 700, 10), T("hold", "Hold after (ms)", 520, 150, 1200, 20)],
  beats: [
    { name: "Seed", note: "a glowing seed in her hand", run: async (C) => { const a = FLO(), id = flSeed(C, FL_IDS), rgb = FL_SEEDS[id].rgb, h = nfHand(a);
      sfx("Item1", .3); flashActor(a, "#d8ffc8", 260).catch(() => {});
      addP("hit", { x: h.x, y: h.y, life: tv(C, "cup") + 80, draw: (c, p, u) => { const k = EASE.outCubic(Math.min(1, u * 1.6)); glow(c, p.x, p.y, 22 * a.s * k, rgb, .85); glow(c, p.x, p.y, 6 * a.s * k, "255,255,240", 1); } });
      nfPollen(h, 6, rgb, { s: a.s, r: 10, rise: .3 }); await wait(tv(C, "cup")); } },
    { name: "Plant", gate: true, note: "it drops at her heel; the soil bursts; it sprouts and the Clock draws", run: async (C) => { const a = FLO(), id = flSeed(C, FL_IDS), rgb = FL_SEEDS[id].rgb, b = flGround(a);
      await nfFly(nfHand(a), { x: b.x, y: b.y - 4 }, { ms: tv(C, "toss"), arc: 70, rgb, r: 5 * a.s });
      markGate(); sfx("SE_BTL_FootStepGrass_1", .45); sfx("BattleCursor_2", .32); dustBurst(b, { n: 12, s: a.s, rgb: "150,120,86" });
      const G = { st: 0, t: 0, rgb, pulse: 1, gone: null, flash: -1 }; C.G = G; flSprout(a, G, 9000); flClock(a, G, 9000);
      ring({ x: b.x, y: b.y }, { rgb, r1: 70 * a.s, ms: 520, w: 4, s: a.s });
      await tween(420, EASE.lin, (u) => { G.st = EASE.outBack ? EASE.outBack(u) * .6 : u * .6; G.pulse = 1 - u; });
      nfPetalBurst({ x: b.x, y: b.y - 10 * a.s }, 8, FL_LEAF, { s: a.s * .9, leaf: true, up: 1.1 }); sfx("BattleCursor_2", .3); await wait(tv(C, "hold")); } },
    ...nfSI("Battle Gardening: the free attack (the game's own attack, HR counts as 0)", async (C) => { if (tv(C, "bg") !== 1) return; const a = FLO(), t = flFoe();
      await stepIn(a, t, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 14); await wait(240); await backHome(a, { quiet: true }); }),
  ] });

// ───────── Graft: swap the seed, the Clock keeps its sections
def("fl_graft", { status: "approved", changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The new seed's planting plays BattleCursor_2 instead of Flower; the seed pulse is BattleCursor_2 too."}], who: "hina", boss: "flo", foes: 1, name: "Graft", icon: "ic_graft", tag: "Action · a seed planted and 1+ sections filled",
  intro: "Hina kneels and pulls the old sprout. It comes up in a puff of its own petals. A new seed drops into the same soil and sprouts already grown to the Clock's size; the Clock ring blinks but keeps its sections.",
  rules: "The ◆ beat is the swap. The removed seed counts as leaving the garden: Tree of Life / Greater Chloromancy / Wrathful Carnation play their own takes after this one.",
  tune: [TO("from", "Old seed", FL_IDS.map((i) => FL_SEEDS[i].n), 4), flSeedTune(FL_IDS, 13), flTTune(1, 3, 2), T("pull", "Pull (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 520, 150, 1200, 20)],
  beats: [
    { name: "The old seed", note: "the garden as it stands", run: async (C) => { const old = FL_IDS[tv(C, "from")]; flGarden(C, old, flT(C), 9000); await flPulse(C, 260); } },
    { name: "Pull", note: "she pulls it; it comes up in a puff of its petals", run: async (C) => { const a = FLO(), G = C.G, old = FL_IDS[tv(C, "from")];
      sfx("SE_BTL_FootStepGrass_2", .4); await lean(a, 10 * a.baseFlip, 180);
      await tween(tv(C, "pull"), EASE.lin, (u) => { G.gone = u; }); nfPetalBurst(flBloomPt(a, G), 14, FL_SEEDS[old].rgb, { s: a.s, up: 1.6 }); sfx("Wind2", .25); lean(a, 0, 160).catch(() => {}); } },
    { name: "Graft", gate: true, note: "the new seed drops in; it sprouts at the Clock's size; the ring blinks", run: async (C) => { const a = FLO(), id = flSeed(C, FL_IDS), rgb = FL_SEEDS[id].rgb, b = flGround(a), T0 = flT(C);
      markGate(); sfx("BattleCursor_2", .32); dustBurst(b, { n: 8, s: a.s, rgb: "150,120,86" });
      const G = { st: 0, t: T0, rgb, pulse: 1, gone: null, flash: T0 - 1 }; C.G = G; flSprout(a, G, 6000); flClock(a, G, 6000);
      await tween(380, EASE.lin, (u) => { G.st = u * T0; G.pulse = 1 - u; }); G.flash = -1; sfx("BattleCursor_2", .3); await wait(tv(C, "hold")); } },
  ] });

// ───────── turn end: the Clock fills 1 section, the sprout grows (Green Thumb +1 / -1, Brambleheart fill in Crisis)
def("fl_grow", { status: "approved", who: "hina", boss: "flo", foes: 1, name: "Growth Clock · turn end", icon: "ic_green-thumb", tag: "Every turn end with a seed planted · 1 section fills",
  intro: "The small beat that plays at the end of each of Hina's turns: the next Clock segment lights in the seed's colour, the sprout grows a size with a jelly squash, and a puff of pollen rises. Green Thumb's +1 lights two segments in a row; −1 makes the light pull back. Brambleheart's fill (after HP loss in Crisis) grows thorns on the stem.",
  rules: "About 0.7 s, so it never slows the turn. The seed's own turn-end take (if it has one) plays right after it.",
  tune: [flSeedTune(FL_IDS, 13), flTTune(0, 3, 1), TO("mode", "Fill", ["Normal (+1)", "Green Thumb +1 more", "Green Thumb 1 fewer", "Brambleheart (Crisis)"], 0), T("fill", "Segment fill (ms)", 320, 150, 700, 10), T("hold", "Hold after (ms)", 380, 100, 900, 20)],
  beats: [
    ...nfSI("the end of Hina's turn", async (C) => { await wait(120); }),
    { name: "Fill", gate: true, note: "the next segment lights; the sprout grows a size", run: async (C) => { const a = FLO(), id = flSeed(C, FL_IDS), T0 = flT(C), mode = nfG(C, "mode");
      C.bramble = mode === 3; const G = flGarden(C, id, T0, 5000); const add = mode === 1 ? 2 : mode === 2 ? 0 : 1;
      if (mode === 3) { sfx("SE_BTL_HitBlowS", .3); flashActor(a, "#ffb0a0", 260).catch(() => {}); }
      markGate();
      for (let k = 0; k < Math.max(1, add); k++) { const to = T0 + (add ? k + 1 : 0); G.flash = to - 1; sfx("clock_advance", .35);
        await tween(tv(C, "fill"), EASE.lin, (u) => { G.t = add ? lerp(to - 1, to, EASE.outCubic(u)) : lerp(T0 + 1, T0, EASE.outCubic(u)); G.st = G.t; G.pulse = Math.sin(u * Math.PI) * .6; }); }
      if (!add) { G.flash = T0; sfx("down1", .25); await wait(200); }
      G.flash = -1; nfPollen(flBloomPt(a, G), 10, G.rgb, { s: a.s, r: 18 }); sfx("BattleCursor_2", .28); await wait(tv(C, "hold")); } },
  ] });

// ───────── the seed leaves (4th section, Graft, Carnation, scene end) + Tree of Life / Greater Chloromancy
def("fl_leave", { status: "approved", changes: [{"id":"r2-sfx","re":"(from the Flower sound note on the small seed takes: keep it for big moves)","text":"The full bloom when the 4th section lights now plays Flower. It's the one big Floralist moment, so it keeps the flower-field sound. Nothing else changed in this take."}], who: "hina", boss: "flo", side: "ally", foes: 1, name: "The seed leaves · Tree of Life", icon: "ic_tree-of-life", tag: "4th section fills · the seed leaves, the Clock empties",
  intro: "The last segment lights, the flower opens all the way and holds a breath, then scatters into the wind and the Clock ring fades. With Tree of Life, a stream of its petals flows to an ally in Crisis and the heal beat lands. With Greater Chloromancy, the flower's light flashes once more before it scatters (the reproduced row then plays as its own take).",
  rules: "The ◆ beat is the removal. Tree of Life heals 5 + SL × 5 HP (the game's number). Seeds leaving at battle end skip the bloom and just fade.",
  tune: [flSeedTune(FL_IDS, 13), TO("tree", "Tree of Life", ["No", "Yes, an ally in Crisis"], 1), TO("greater", "Greater Chloromancy (20 MP)", ["No", "Yes"], 0), T("open", "Full bloom (ms)", 480, 200, 1000, 10), T("stream", "Petal stream (ms)", 520, 250, 1000, 10), T("hold", "Hold after (ms)", 480, 100, 1200, 20)],
  beats: [
    { name: "Last section", note: "the 4th segment lights; the flower opens all the way", run: async (C) => { const a = FLO(), id = flSeed(C, FL_IDS), G = flGarden(C, id, 3, 8000);
      G.flash = 3; sfx("clock_advance", .35); sfx("Flower", .3); await tween(tv(C, "open"), EASE.lin, (u) => { G.t = 3 + u; G.st = 3 + EASE.outBack(u); G.pulse = u * .8; }); G.flash = -1;
      if (nfG(C, "greater") === 1) { sfx("Saint2", .3); flash(`rgba(${G.rgb},.22)`, .5, 40, 220); bbFx("gm_glint", flBloomPt(a, G), a, .5); await wait(260); } } },
    { name: "Scatter", gate: true, note: "it scatters into the wind; the Clock ring fades", run: async (C) => { const a = FLO(), G = C.G, p = flBloomPt(a, G);
      markGate(); sfx("Wind4", .3); nfPetalBurst(p, 26, G.rgb, { s: a.s * 1.1, sp: 2.2, up: 1.4, life: 1300 }); nfPollen(p, 12, G.rgb, { s: a.s, r: 22 });
      await tween(380, EASE.lin, (u) => { G.gone = u; }); } },
    { name: "Tree of Life", note: "a petal stream to the ally in Crisis; the heal beat", run: async (C) => { if (nfG(C, "tree") !== 1) { await wait(tv(C, "hold") * .5); return; }
      const a = FLO(), t = moveTarget(0) || nfAllies()[0], G = C.G; sfx("Heal1", .25);
      await flStream(flBloomPt(a, G), nfMid(t), G.rgb, tv(C, "stream"), { s: a.s }); nfHeal(t, "hp", 5 + 5 * 5); await wait(tv(C, "hold")); } },
  ] });

// ───────── aura seeds: Resistances, status immunity, die steps (Narcissus, Dahlia, Hawthorn, Strelitzia, Wardwattle T0-1, Lotus, Protea)
const FL_AURA = ["s-narc", "s-dahlia", "s-haw", "s-strel", "s-lotus", "s-prot"];
def("fl_aura", { changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The Flower sound is gone from the seed pulse that opens this take; it now plays a soft BattleCursor_2. Flower now plays only on the big full bloom when a seed leaves the garden (The seed leaves · Tree of Life)."}], who: "hina", boss: "flo", side: "ally", foes: 1, name: "Aura seeds (Resistance · immunity · die step)", icon: "ic_arctic-narcissus", tag: "Passive while planted · yours at low T, the party's at high T",
  intro: "Plays when the aura turns on or spreads (the plant, or the turn end where T reaches 2 or 3). The bloom pulses and a ring of petals circles Hina; Resistance seeds lay a shield in each element's colour, Lotus and Protea lift a power-up. At T 2-3 the petals ride out to every ally and the same ward lands on each.",
  rules: "The ◆ beat is where the game applies the effect. No lasting overlay: the effect icons are the game's own (a lasting tint would stack badly with other buffs).",
  tune: [flSeedTune(FL_AURA, 0), flTTune(0, 3, 2), T("ring", "Petal ring (ms)", 520, 250, 1000, 10), T("ride", "Petals to allies (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 460, 100, 1000, 20)],
  beats: [
    { name: "Bloom", note: "the sprout pulses", run: async (C) => { const id = flSeed(C, FL_AURA); flGarden(C, id, flT(C), 6500); await flPulse(C, 300); } },
    { name: "Petal ring", note: "petals circle Hina", run: async (C) => { const a = FLO(), G = C.G, m = center(a), R = wid(a) * .7, L = tv(C, "ring");
      sfx("Wind7", .25);
      for (let i = 0; i < 10; i++) addP("hit", { x: m.x, y: m.y, life: L + 200, i, draw: (c, p, u) => { const an = p.i / 10 * Math.PI * 2 + u * 7, x = p.x + Math.cos(an) * R, y = p.y + Math.sin(an) * R * .32 + (1 - u) * 20, al = Math.sin(u * Math.PI);
        c.save(); c.translate(x, y); c.rotate(an); c.fillStyle = `rgba(${G.rgb},${al})`; c.beginPath(); c.ellipse(0, 0, 6 * a.s, 3.2 * a.s, 0, 0, Math.PI * 2); c.fill(); c.restore(); } });
      await wait(L * .8); } },
    { name: "Ward", gate: true, note: "the ward lands on Hina (and on every ally at T 2-3)", run: async (C) => { const a = FLO(), id = flSeed(C, FL_AURA), S = FL_SEEDS[id], G = C.G, T0 = flT(C);
      const party = (S.kind === "res" ? T0 >= 2 : T0 >= 3) ? [a, ...nfAllies()] : [a]; const show = S.kind === "boost" && T0 < 2 ? "imm" : S.kind;
      markGate();
      const land = (t) => { if (show === "res") { for (const el of S.els) bbFx("sym_shield_" + el, feet(t), t, .95); sfx("Reflection", .25); }
        else if (show === "boost") { buffBeat(t); }
        else { clip("045_cure_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .7 }); sfx("Saint1", .22); }
        flashActor(t, `rgb(${G.rgb})`, 300).catch(() => {}); twinkles(center(t), { n: 6, r: 50 * t.s, rgb: G.rgb }); };
      land(a);
      if (party.length > 1) { const from = flBloomPt(a, G); for (const t of party.slice(1)) { (async () => { await flStream(from, nfMid(t), G.rgb, tv(C, "ride"), { n: 6, s: a.s }); land(t); })().catch(() => {}); } await wait(tv(C, "ride") + 80); }
      await wait(tv(C, "hold")); } },
  ] });

// ───────── type seeds: Chrysanthemum, Magnolia, Dandelion: the party's damage becomes the picked type
const FL_TYPE = ["s-chrys", "s-magn", "s-dand"];
def("fl_retype", { changes: [{"id":"r2-sfx","re":"(marked Needs changes without a note; it shares the seed pulse the Flower note was about)","text":"The Flower sound is gone from the seed pulse that opens this take; it now plays a soft BattleCursor_2. Flower now plays only on the big full bloom when a seed leaves the garden (The seed leaves · Tree of Life). If something else needs changing here, tell me."}], who: "hina", boss: "flo", side: "ally", foes: 1, name: "Type seeds (party damage becomes X)", icon: "ic_blazing-chrysanthemum", tag: "Turn end, T 1-3 · pick a type · ignores Resistances",
  intro: "After the type pick at the turn end: the bloom bursts in the element's colour and motes of it ride out to every ally's weapon hand, where they catch like a small flame (fire), frost (ice), spark (bolt)… The next hits from the party play their element clip on their own.",
  rules: "The ◆ beat is the switch. A repeat of the same type (the pick didn't change) plays only the bloom pulse.",
  tune: [flSeedTune(FL_TYPE, 0), TO("el", "Picked type", ["First of the pair", "Second of the pair"], 1), TO("same", "Same as last turn", ["No", "Yes (pulse only)"], 0), T("ride", "Motes to allies (ms)", 460, 200, 900, 10), T("hold", "Hold after (ms)", 520, 100, 1000, 20)],
  beats: [
    { name: "Bloom", note: "the sprout pulses", run: async (C) => { const id = flSeed(C, FL_TYPE); flGarden(C, id, Math.max(1, flT(C) || 2), 6000); await flPulse(C, 300); } },
    { name: "Switch", gate: true, note: "the bloom bursts in the element; motes ride to every weapon hand", run: async (C) => { const a = FLO(), id = flSeed(C, FL_TYPE), G = C.G;
      const el = NF_GV && NF_GV.el ? NF_GV.el : FL_SEEDS[id].els[tv(C, "el")], rgb = NF_EL[el];
      markGate(); if (nfG(C, "same") === 1) { await wait(200); return; }
      const p = flBloomPt(a, G); sfx(NF_SFX[el], .3); bloom(p, 60 * a.s, rgb, 420); nfPetalBurst(p, 10, rgb, { s: a.s, up: 1.2 });
      for (const t of [a, ...nfAllies()]) (async () => { if (t !== a) await flStream(p, nfHand(t), rgb, tv(C, "ride"), { n: 5, s: a.s });
        const h = nfHand(t); addP("hit", { x: h.x, y: h.y, life: 700, draw: (c, q, u) => { glow(c, q.x, q.y + Math.sin(u * 20) * 2, 18 * t.s * (1 - u * .4), rgb, .9 * (1 - u)); } }); sparks(h, 6, rgb, .6); })().catch(() => {});
      await wait(tv(C, "ride") + tv(C, "hold")); } },
  ] });

// ───────── status seeds: Asphodel (Shaken), Rose (Slow), Peony (Dazed), Orchid (Weak) at T 1 (one foe) / T 2 (every foe)
const FL_STATUS = ["s-aspho", "s-rose", "s-peony", "s-orch"];
def("fl_status", { changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The Flower sound is gone from the seed pulse that opens this take; it now plays a soft BattleCursor_2. Flower now plays only on the big full bloom when a seed leaves the garden (The seed leaves · Tree of Life)."}], who: "hina", boss: "flo", foes: 3, name: "Status seeds (T 1 one foe · T 2 every foe)", icon: "ic_grave-asphodel", tag: "Turn end · Shaken / Slow / Dazed / Weak",
  intro: "The bloom puffs a cloud of spores in its colour. At T 1 the cloud drifts to the one foe she picked; at T 2 it spreads over every foe she can see. The status cue plays on each foe it lands on.",
  rules: "The ◆ beat is the status landing (the game's status icon appears there). Foes that already have the status just shrug the cloud off.",
  tune: [flSeedTune(FL_STATUS, 0), flTTune(1, 2, 1), T("drift", "Spore drift (ms)", 560, 250, 1100, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Bloom", note: "the sprout pulses", run: async (C) => { const id = flSeed(C, FL_STATUS); flGarden(C, id, flT(C), 6000); await flPulse(C, 300); } },
    { name: "Spores", gate: true, note: "the cloud drifts to the foe (T 1) or every foe (T 2); the status lands", run: async (C) => { const a = FLO(), id = flSeed(C, FL_STATUS), S = FL_SEEDS[id], G = C.G;
      const foes = flT(C) >= 2 ? nfFoes() : [flFoe()], p = flBloomPt(a, G), D = tv(C, "drift"); sfx("Pollen", .35);
      for (const t of foes) for (let i = 0; i < 16; i++) { const d = rnd(0, D * .3); addP("hit", { x: p.x, y: p.y, life: D + 300, d, draw: (c, q, u) => { const ms = u * (D + 300) - q.d; if (ms < 0) return; const k = Math.min(1, ms / D), e = EASE.sine(k), to = nfMid(t);
        const x = lerp(q.x, to.x + Math.sin(ms / 90 + q.d) * 16 * t.s, e), y = lerp(q.y, to.y, e) - Math.sin(e * Math.PI) * 50; glow(c, x, y, 14 * a.s * (1 + k * .8), S.rgb, .5 * (1 - Math.max(0, k - .8) * 4)); } }); }
      await wait(D); markGate();
      for (const t of foes) { addP("hit", { x: nfMid(t).x, y: nfMid(t).y, life: 600, draw: (c, q, u) => glow(c, q.x, q.y, wid(t) * .6 * (1 + u * .4), S.rgb, .45 * (1 - u)) }); nfStatus(t, S.st).catch(() => {}); }
      await wait(500 + tv(C, "hold")); } },
  ] });

// ───────── T 3 of the status seeds: damage to each foe suffering the status (dark / physical / light / poison)
def("fl_bloom", { changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The flower opening wide now plays BattleCursor_2 instead of Flower."}], who: "hina", boss: "flo", foes: 3, name: "Status seeds T 3 (damage to the afflicted)", icon: "ic_star-peony", tag: "Turn end, T 3 · 15 + SL damage to each foe suffering the status",
  intro: "The flower opens wide. Under every foe suffering its status, the ground splits and a bloom of the same flower erupts in the damage element: thorny vines (physical), a dark lily (dark), a starburst (light), a toxic puff (poison). Foes without the status are left alone.",
  rules: "The ◆ beat is the damage (+5 at level 30; Green Thumb: ignores Resistances). The eruptions are staggered by 90 ms so a group reads one by one.",
  tune: [flSeedTune(FL_STATUS, 2), TO("hit", "Foes suffering the status", ["1", "2", "3"], 1), T("rise", "Eruption (ms)", 360, 180, 800, 10), T("hold", "Hold after (ms)", 520, 100, 1000, 20)],
  beats: [
    { name: "Open", note: "the flower opens wide", run: async (C) => { const id = flSeed(C, FL_STATUS), G = flGarden(C, id, 3, 6000); await tween(300, EASE.lin, (u) => { G.st = 3 + u * .8; G.pulse = u; }); sfx("BattleCursor_2", .26); } },
    { name: "Eruption", gate: true, note: "a bloom erupts under each afflicted foe; the hit", run: async (C) => { const a = FLO(), id = flSeed(C, FL_STATUS), S = FL_SEEDS[id], el = S.el, rgb = NF_EL[el];
      const foes = NF_PAGE ? nfFoes().slice(0, tv(C, "hit") + 1) : nfFoes(); markGate();
      for (let i = 0; i < foes.length; i++) { const t = foes[i]; (async () => { await wait(i * 90); const f = feet(t);
        sfx("SE_BTL_FootStepGrass_1", .3); dustBurst(f, { n: 10, s: t.s, rgb: "120,96,70" });
        if (el === "physical") { for (let k = 0; k < 5; k++) addP("hit", { x: f.x + rnd(-.3, .3) * wid(t), y: f.y, life: tv(C, "rise") + 300, k, draw: (c, q, u) => { const h = hgt(t) * .9 * EASE.outBack(Math.min(1, u * 1.6)), al = 1 - Math.max(0, u - .7) / .3;
          c.strokeStyle = `rgba(${FL_STEM},${al})`; c.lineWidth = 4 * t.s; c.beginPath(); c.moveTo(q.x, q.y); c.quadraticCurveTo(q.x + (q.k - 2) * 12 * t.s, q.y - h * .5, q.x + (q.k - 2) * 4 * t.s, q.y - h); c.stroke(); } }); }
        else bbFx(el === "dark" ? "dark_eruption" : el === "light" ? "light_smite" : "mu_hit_poison", f, t, el === "poison" ? .9 : 1);
        nfPetalBurst({ x: f.x, y: f.y - hgt(t) * .5 }, 10, S.rgb, { s: t.s, up: 1.8 });
        await wait(tv(C, "rise") * .6); nfElHit(t, el, .8); hitReact(t, "normal"); if (NF_PAGE) gameNum(t, 20, { element: el }); })().catch(() => {}); }
      await wait(foes.length * 90 + tv(C, "rise") + tv(C, "hold")); } },
  ] });

// ───────── heal seeds: Remedy Lily (cleanse, HP), Golden Ginkgo (cleanse, MP)
const FL_HEAL = ["s-lily", "s-ginkgo"];
def("fl_heal", { changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The Flower sound is gone from the seed pulse that opens this take; it now plays a soft BattleCursor_2. Flower now plays only on the big full bloom when a seed leaves the garden (The seed leaves · Tree of Life)."}], who: "hina", boss: "flo", side: "ally", foes: 1, name: "Heal seeds (Remedy Lily · Golden Ginkgo)", icon: "ic_remedy-lily", tag: "Turn end · T 1 cleanse · T 2-3 HP (Lily) or MP (Ginkgo)",
  intro: "The bloom lifts a soft rain of glowing pollen over the whole party. At T 1 the rain washes the statuses off (the cure beat on each ally); at T 2-3 it carries the HP or MP beat to everyone she can see.",
  rules: "The ◆ beat is the recovery (+10 at level 30). The rain lands on Hina and every ally at once, with a 60 ms stagger.",
  tune: [flSeedTune(FL_HEAL, 0), flTTune(1, 3, 2), T("rain", "Pollen rain (ms)", 640, 300, 1200, 10), T("hold", "Hold after (ms)", 480, 100, 1000, 20)],
  beats: [
    { name: "Bloom", note: "the sprout pulses", run: async (C) => { const id = flSeed(C, FL_HEAL); flGarden(C, id, flT(C), 6000); await flPulse(C, 300); } },
    { name: "Pollen rain", gate: true, note: "glowing pollen falls on the party; cure or recovery beat", run: async (C) => { const a = FLO(), id = flSeed(C, FL_HEAL), S = FL_SEEDS[id], G = C.G, party = [a, ...nfAllies()], R = tv(C, "rain");
      sfx("Pollen", .3); for (const t of party) for (let i = 0; i < 12; i++) addP("hit", { x: OX(t) + rnd(-.5, .5) * wid(t), y: OY(t) - hgt(t) * 1.25 - rnd(0, 40), vy: rnd(.12, .22), vx: rnd(-.03, .03), life: rnd(R * .7, R), draw: (c, q, u) => { const al = Math.sin(u * Math.PI); glow(c, q.x, q.y, 7 * t.s, G.rgb, .85 * al); glow(c, q.x, q.y, 2 * t.s, "255,255,240", al); } });
      await wait(R * .55); markGate();
      const kind = flT(C) <= 1 ? "cure" : S.heal, n = S.heal === "hp" ? 15 + 5 : 5 + 5;
      for (let i = 0; i < party.length; i++) { const t = party[i]; (async () => { await wait(i * 60); nfHeal(t, kind, n); })().catch(() => {}); }
      await wait(R * .45 + tv(C, "hold")); } },
  ] });

// ───────── Hermit Iris: the reveal
def("fl_iris", { changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The Flower sound is gone from the seed pulse that opens this take; it now plays a soft BattleCursor_2. Flower now plays only on the big full bloom when a seed leaves the garden (The seed leaves · Tree of Life)."}], who: "hina", boss: "flo", foes: 1, name: "Hermit Iris", icon: "ic_hermit-iris", tag: "Turn end · pick a foe · its stats are revealed (T 2-3: affinities too)",
  intro: "The iris opens like an eye. A soft blue beam reaches from the flower to the picked foe, and a band of light scans it head to feet; at T 2-3 the band runs twice, the second time in the colours of the elements (affinities).",
  rules: "The ◆ beat is where the game marks the foe Studied (its card fills in for everyone).",
  tune: [flTTune(1, 3, 1), T("beam", "Beam (ms)", 360, 150, 800, 10), T("scan", "Scan (ms)", 620, 300, 1200, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Iris opens", note: "the sprout pulses; the flower opens like an eye", run: async (C) => { flGarden(C, "s-iris", flT(C), 7000); await flPulse(C, 320); sfx("Stare", .3); } },
    { name: "Scan", gate: true, note: "a beam to the foe; a band of light scans it head to feet", run: async (C) => { const a = FLO(), t = flFoe(), G = C.G, A = flBloomPt(a, G), B = nfMid(t), L = tv(C, "beam"), S = tv(C, "scan"), two = flT(C) >= 2;
      const Tot = L + S * (two ? 2 : 1) + 300; sfx("Magic1", .25);
      addP("hit", { x: A.x, y: A.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, g = EASE.outCubic(Math.min(1, ms / L)), fade = ms > Tot - 300 ? (Tot - ms) / 300 : 1;
        c.strokeStyle = `rgba(${G.rgb},${.7 * fade})`; c.lineWidth = 3; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(lerp(A.x, B.x, g), lerp(A.y, B.y, g)); c.stroke(); glow(c, lerp(A.x, B.x, g), lerp(A.y, B.y, g), 18, G.rgb, .7 * fade); } });
      await wait(L); markGate(); sfx("Skill2", .28); flashActor(t, "#c8d4ff", 300).catch(() => {});
      const top = OY(t) - hgt(t) * 1.02, w = wid(t) * .75;
      for (let pass = 0; pass < (two ? 2 : 1); pass++) { const cols = pass ? ["255,120,50", "140,215,255", "255,226,80", "150,245,200"] : [G.rgb];
        addP("hit", { x: OX(t), y: top, life: S, draw: (c, p, u) => { const y = lerp(top, OY(t), EASE.sine(u)), al = Math.sin(u * Math.PI), col = cols[Math.floor(u * cols.length) % cols.length];
          const g = c.createLinearGradient(0, y - 24, 0, y + 6); g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(.8, `rgba(${col},${.45 * al})`); g.addColorStop(1, `rgba(255,255,255,${.9 * al})`); c.fillStyle = g; c.fillRect(p.x - w, y - 24, w * 2, 30); } });
        await wait(S); if (pass) sfx("BattleCursor_2", .3); }
      twinkles(nfMid(t), { n: 6, r: 40 * t.s, rgb: G.rgb }); await wait(tv(C, "hold")); } },
  ] });

// ───────── Pilgrim Gazalia: IP back to a PC (T 1-2) or every PC (T 3)
def("fl_gaz", { changes: [{"id":"r2-sfx","re":"remove the flower sfx, it's sfx sequence actually sounds too strong … keep it for big moves, remove it for small move, when it comes to planting seeds, use BattleCursor_2 sfx instead","text":"The Flower sound is gone from the seed pulse that opens this take; it now plays a soft BattleCursor_2. Flower now plays only on the big full bloom when a seed leaves the garden (The seed leaves · Tree of Life)."}], who: "hina", boss: "flo", side: "ally", foes: 1, name: "Pilgrim Gazalia", icon: "ic_pilgrim-gazalia", tag: "Turn end · T 1-2 one PC regains 2 IP · T 3 every PC regains 1",
  intro: "The flower shakes loose a seed pod (two at T 1-2) that arcs into the chosen PC's satchel; at T 3 one pod flies to every PC. A small sparkle and the IP pips refill on the HUD.",
  rules: "The ◆ beat is the IP gain (the HUD pips refill there).",
  tune: [flTTune(1, 3, 1), T("arc", "Pod flight (ms)", 480, 250, 900, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Bloom", note: "the sprout pulses", run: async (C) => { flGarden(C, "s-gaz", flT(C), 6000); await flPulse(C, 300); } },
    { name: "Pods", gate: true, note: "seed pods arc into the satchel(s); sparkle", run: async (C) => { const a = FLO(), G = C.G, three = flT(C) >= 3, who = three ? [a, ...nfAllies()] : [moveTarget(0) || nfAllies()[0]], p = flBloomPt(a, G);
      sfx("Item1", .3);
      for (const t of who) for (let k = 0; k < (three ? 1 : 2); k++) (async () => { await wait(k * 120); const to = { x: OX(t) - face(t) * wid(t) * .2, y: OY(t) - hgt(t) * .45 };
        await nfFly(p, to, { ms: tv(C, "arc"), arc: 90, rgb: G.rgb, r: 6 * a.s }); bbFx("gm_glint", to, t, .35); sfx("BattleCursor_2", .3); })().catch(() => {});
      await wait(tv(C, "arc")); markGate(); await wait(240 + tv(C, "hold")); } },
  ] });

// ───────── Hookleaf Nightshade: rider on Hina's hit (poison; T 2-3 first poison hit: + SL and Poisoned)
def("fl_hook", { status: "approved", who: "hina", boss: "flo", foes: 1, name: "Hookleaf Nightshade (on Hina's hit)", icon: "ic_hookleaf-nightshade", tag: "While planted · Hina's damage is poison · T 2-3 first hit: + SL and Poisoned",
  intro: "Rides on Hina's own attack. As it lands, purple hooked vines whip out of the hit and coil round the foe, the poison clip plays and the hit reads as poison. At T 2-3 on her first poison hit of the turn, the vines squeeze once more and the Poisoned cue lands.",
  rules: "The ◆ beat is where the game swaps the type (and adds the extra damage at T 2-3).",
  tune: [flTTune(0, 3, 2), TO("first", "First poison hit this turn", ["No", "Yes"], 1), T("coil", "Vine coil (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    ...nfSI("Hina's attack (the game's own animation)", async (C) => { flGarden(C, "s-hook", flT(C), 6000); const a = FLO(), t = flFoe(); await stepIn(a, t, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(t), { scale: t.s }); }),
    { name: "Hooked vines", gate: true, note: "purple vines whip out of the hit and coil round the foe", run: async (C) => { const t = flFoe(), m = nfMid(t), L = tv(C, "coil"), V = "166,106,214";
      if (!C.G) flGarden(C, "s-hook", flT(C), 5000); markGate(); sfx("Twine", .3);
      for (let k = 0; k < 3; k++) addP("hit", { x: m.x, y: m.y, life: L + 300, k, draw: (c, p, u) => { const g = EASE.outCubic(Math.min(1, u * (L + 300) / L)), al = 1 - Math.max(0, u - .75) * 4, R = wid(t) * (.55 - g * .15);
        c.strokeStyle = `rgba(${V},${al})`; c.lineWidth = 3.5 * t.s; c.beginPath(); for (let i = 0; i <= 30 * g; i++) { const an = i / 30 * Math.PI * 2.4 + p.k * 2.1, y = p.y + (i / 30 - .5) * hgt(t) * .6; i ? c.lineTo(p.x + Math.cos(an) * R, y + Math.sin(an) * R * .25) : c.moveTo(p.x + Math.cos(an) * R, y + Math.sin(an) * R * .25); } c.stroke(); } });
      nfElHit(t, "poison", .8); hitReact(t, "normal"); if (NF_PAGE) gameNum(t, 18, { element: "poison" }); await wait(L); } },
    { name: "Squeeze (T 2-3, first hit)", note: "the vines squeeze once more; Poisoned", run: async (C) => { const t = flFoe(); if (flT(C) < 2 || nfG(C, "first") !== 1) { await wait(tv(C, "hold") * .5); backHome(FLO(), { quiet: true }).catch(() => {}); return; }
      sfx("SE_BTL_HitBlowS", .3); hitReact(t, "light"); if (NF_PAGE) gameNum(t, 5, { element: "poison" }); await nfStatus(t, "poisoned"); await backHome(FLO(), { quiet: true }); await wait(tv(C, "hold") * .5); } },
  ] });

// ───────── Wardwattle: the thorn counter after a melee hit on Hina (T 2: physical, T 3: + poison)
def("fl_ward", { status: "approved", who: "hina", boss: "flo", foes: 1, name: "Wardwattle (thorn counter)", icon: "ic_wardwattle", tag: "After a melee hit on Hina · T 2 physical · T 3 then poison",
  intro: "The foe's melee hit lands on Hina. Brambles burst from her garden and lash the attacker before it can step back: a thorny whip (physical). At T 3 the thorns drip and a second lash spits poison.",
  rules: "Automatic (no ask). Both hits land after the attack resolves; the ◆ beat is the first lash.",
  tune: [flTTune(2, 3, 3), T("lash", "Bramble lash (ms)", 260, 120, 600, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    ...nfSI("the foe's melee hit on Hina (its own animation)", async (C) => { flGarden(C, "s-ward", flT(C), 7000); const a = FLO(), t = flFoe(); await stepIn(t, a, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(a), { scale: a.s }); hitReact(a, "normal"); gameNum(a, 9); await wait(200); }),
    { name: "Lash", gate: true, note: "brambles burst from the garden and whip the attacker", run: async (C) => { if (!C.G) flGarden(C, "s-ward", flT(C), 6000); const a = FLO(), t = flFoe(), A = flGround(a), B = nfMid(t), L = tv(C, "lash");
      markGate(); sfx("Twine", .35);
      addP("hit", { x: A.x, y: A.y, life: L + 260, draw: (c, p, u) => { const g = EASE.outCubic(Math.min(1, u * (L + 260) / L)), al = 1 - Math.max(0, u - .7) / .3, ex = lerp(A.x, B.x, g), ey = lerp(A.y, B.y, g) - Math.sin(g * Math.PI) * 50;
        c.strokeStyle = `rgba(110,140,70,${al})`; c.lineWidth = 5 * a.s; c.beginPath(); c.moveTo(A.x, A.y); c.quadraticCurveTo((A.x + ex) / 2, Math.min(A.y, ey) - 60, ex, ey); c.stroke();
        c.strokeStyle = `rgba(90,60,40,${al})`; c.lineWidth = 2; for (let i = 1; i < 6; i++) { const v = i / 6 * g, x = lerp(A.x, ex, v), y = lerp(A.y, ey, v) - Math.sin(v * Math.PI) * 50; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 5, y - 6); c.stroke(); } } });
      await wait(L); sfx("SE_BTL_HitBlowM", .4); sparks(B, 10, "200,220,140", .8); hitReact(t, "normal"); if (NF_PAGE) gameNum(t, 10); await wait(160); } },
    { name: "Poison (T 3)", note: "a second lash spits poison", run: async (C) => { const t = flFoe(); if (flT(C) < 3) { await backHome(t, { quiet: true }); await wait(tv(C, "hold") * .5); return; }
      sfx("Twine", .3); await wait(200); nfElHit(t, "poison", .8); hitReact(t, "light"); if (NF_PAGE) gameNum(t, 10, { element: "poison" }); await wait(260); await backHome(t, { quiet: true }); await wait(tv(C, "hold") * .5); } },
  ] });

// ───────── Wrathful Carnation: when it leaves, a foe is taunted (must include Hina in its targets)
def("fl_carn", { status: "approved", who: "hina", boss: "flo", foes: 1, name: "Wrathful Carnation (taunt)", icon: "ic_wrathful-carnation", tag: "When it leaves · one foe must include Hina in its targets until her next turn ends",
  intro: "The carnation bursts into a pungent yellow cloud that rolls over the picked foe. The foe sneezes, snaps its head round and glares at Hina (a red flash, a lean towards her), and a jagged yellow mark rings it while the taunt lasts (the game's status icon).",
  rules: "The ◆ beat is the taunt landing. Plays after \"The seed leaves\" (or after the uproot at a turn end).",
  tune: [T("cloud", "Cloud roll (ms)", 520, 250, 1000, 10), T("glare", "Glare (ms)", 380, 150, 800, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Burst", note: "the carnation bursts into a yellow cloud", run: async (C) => { const a = FLO(), G = flGarden(C, "s-carn", 2, 6000); sfx("SmokeBomb", .3); nfPetalBurst(flBloomPt(a, G), 18, G.rgb, { s: a.s, up: 1.6 }); await tween(260, EASE.lin, (u) => { G.gone = u; }); } },
    { name: "Cloud", note: "it rolls over the foe", run: async (C) => { const a = FLO(), t = flFoe(), D = tv(C, "cloud"), from = flGround(a), to = nfMid(t);
      for (let i = 0; i < 18; i++) addP("hit", { x: from.x, y: from.y - 20, life: D + 400, d: rnd(0, D * .3), draw: (c, q, u) => { const ms = u * (D + 400) - q.d; if (ms < 0) return; const k = Math.min(1, ms / D), e = EASE.sine(k);
        glow(c, lerp(q.x, to.x + Math.sin(ms / 80 + q.d) * 18, e), lerp(q.y, to.y, e) - Math.sin(e * Math.PI) * 40, 18 * (1 + k), "255,214,64", .45 * (1 - Math.max(0, u - .7) / .3)); } });
      await wait(D); } },
    { name: "Glare", gate: true, note: "the foe snaps round and glares at Hina; the taunt mark", run: async (C) => { const a = FLO(), t = flFoe();
      markGate(); sfx("Stare", .35); flashActor(t, "#ff5a3a", 320).catch(() => {}); await lean(t, 10 * t.baseFlip, tv(C, "glare") * .4);
      const m = feet(t); addP("ground", { x: m.x, y: m.y, life: 900, draw: (c, p, u) => { const al = Math.sin(u * Math.PI), R = wid(t) * .65; c.strokeStyle = `rgba(255,214,64,${al})`; c.lineWidth = 3 * t.s; c.beginPath();
        for (let i = 0; i <= 16; i++) { const an = i / 16 * Math.PI * 2, r = R * (i % 2 ? .82 : 1); i ? c.lineTo(p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .32) : c.moveTo(p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .32); } c.stroke(); } });
      statusBeat(t); await wait(tv(C, "glare") * .6); lean(t, 0, 200).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });
