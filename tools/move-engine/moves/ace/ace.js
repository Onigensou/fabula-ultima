// ═════════ Ace of Cards (bonus class) — card sets, traps, vanguards, the coin. Loads after head.js. HOST-NEUTRAL (move-engine).
// Prefix ac*. Look: the class art (navy card backs with gold filigree, ivory faces) + a gambler's flourish (fans, flips,
// slot reels, a roulette wheel, coins). No floating text, no cut-in (Zero Power + crits only). Card indices/pips are card art.
// the game's take (variant JSON): { n: cards, el: "fire"|…, par: 0 even / 1 odd, res: 0 hit / 1 miss, boss: capped number }
Object.assign(GROUPS, { ace: "Ace of Cards · card sets and tricks" });
const ACE = () => WA();
const acFoe = (i = 0) => (NF_PAGE ? foeList()[i] : moveTarget(i)) || foeList()[0];
const AC_SUIT = { D: { g: "♦", el: "air", col: "#1f9b78" }, C: { g: "♣", el: "earth", col: "#a06a22" }, H: { g: "♥", el: "fire", col: "#d23a2e" }, S: { g: "♠", el: "ice", col: "#2f74c4" } };
const AC_EL_SUIT = { air: "D", earth: "C", fire: "H", ice: "S" };
const AC_GOLD = "255,214,120";
const acRgb = (el) => NF_EL[el] || AC_GOLD;

// ───────── the card renderer: every card of a move lives in C.cards and is drawn by one board particle
// card: { x, y, r, s, f (0 back … 1 face), a, g (glow), grgb, face: { v, s } | { j: 1 } | { m: 1 } (monarch) }
function acCardDraw(c, k) {
  if (k.a <= 0) return;
  const w = 20 * k.s, h = 28 * k.s, rr = 3 * k.s;
  c.save(); c.translate(k.x, k.y); c.rotate(k.r || 0);
  if (k.g > 0) { c.globalCompositeOperation = "lighter"; glow(c, 0, 0, w * 1.6, k.grgb || AC_GOLD, .85 * k.g * k.a); }
  c.globalCompositeOperation = "source-over"; c.globalAlpha = k.a;
  c.scale(Math.max(.04, Math.abs(Math.cos(Math.PI * k.f))), 1);
  const path = () => { c.beginPath(); c.moveTo(-w / 2 + rr, -h / 2); c.arcTo(w / 2, -h / 2, w / 2, h / 2, rr); c.arcTo(w / 2, h / 2, -w / 2, h / 2, rr); c.arcTo(-w / 2, h / 2, -w / 2, -h / 2, rr); c.arcTo(-w / 2, -h / 2, w / 2, -h / 2, rr); c.closePath(); };
  path();
  if (k.f < .5) {   // back: navy, gold lattice, gold rose
    c.fillStyle = "#18204a"; c.fill(); c.save(); c.clip(); c.strokeStyle = "rgba(217,180,90,.38)"; c.lineWidth = .7 * k.s;
    for (let i = -6; i <= 6; i++) { c.beginPath(); c.moveTo(i * 4 * k.s - h, -h); c.lineTo(i * 4 * k.s + h, h); c.stroke(); c.beginPath(); c.moveTo(i * 4 * k.s + h, -h); c.lineTo(i * 4 * k.s - h, h); c.stroke(); }
    c.restore(); c.fillStyle = "#d9b45a"; c.beginPath(); c.arc(0, 0, 3.2 * k.s, 0, Math.PI * 2); c.fill();
  } else if (k.face && k.face.m) {   // the Monarch: the joker's face turned into a crowned shadow
    c.fillStyle = "#1a0820"; c.fill(); c.save(); c.clip();
    const gr = c.createRadialGradient(0, h * .1, 1, 0, h * .1, h * .6); gr.addColorStop(0, "rgba(150,60,200,.9)"); gr.addColorStop(1, "rgba(20,4,30,0)"); c.fillStyle = gr; c.fillRect(-w, -h, w * 2, h * 2);
    c.fillStyle = "#06020a"; c.beginPath(); c.ellipse(0, h * .12, w * .26, h * .2, 0, 0, Math.PI * 2); c.fill(); c.fillRect(-w * .38, h * .25, w * .76, h * .3);
    c.fillStyle = "#e6c25a"; c.beginPath(); c.moveTo(-w * .3, -h * .06); c.lineTo(-w * .3, -h * .26); c.lineTo(-w * .15, -h * .14); c.lineTo(0, -h * .32); c.lineTo(w * .15, -h * .14); c.lineTo(w * .3, -h * .26); c.lineTo(w * .3, -h * .06); c.closePath(); c.fill();
    c.fillStyle = "#ffef9a"; c.fillRect(-w * .14, h * .08, w * .08, h * .025); c.fillRect(w * .06, h * .08, w * .08, h * .025);
    c.restore();
  } else if (k.face && k.face.j) {   // joker: harlequin checks, gold star
    c.fillStyle = "#fbf6ea"; c.fill(); c.save(); c.clip(); c.fillStyle = "#151515"; const q = 5 * k.s;
    for (let yy = -h; yy < h; yy += q) for (let xx = -w; xx < w; xx += q) if (((xx + yy) / q) % 2 === 0) c.fillRect(xx, yy, q, q);
    c.fillStyle = "#e8c66a"; c.beginPath(); c.ellipse(0, 0, w * .36, h * .34, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#5a1424"; c.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? 3 * k.s : 7 * k.s; c.lineTo(Math.cos(an) * rad, Math.sin(an) * rad); } c.closePath(); c.fill(); c.restore();
  } else {   // a numbered card: ivory, the suit's pip, its value
    const S = AC_SUIT[k.face.s]; c.fillStyle = "#fbf6ea"; c.fill();
    c.fillStyle = S.col; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `900 ${15 * k.s}px serif`; c.fillText(S.g, 0, 2 * k.s);
    c.font = `900 ${7.5 * k.s}px Signika, sans-serif`; c.fillText(String(k.face.v), -w / 2 + 4 * k.s, -h / 2 + 5.5 * k.s);
  }
  path(); c.globalAlpha = k.a; c.strokeStyle = "#d9b45a"; c.lineWidth = 1.5 * k.s; c.stroke();
  c.restore();
}
function acBoard(C) {
  C.cards = C.cards || []; if (C.board) return; C.board = true;
  addP("hit", { x: 0, y: 0, life: 60000, comp: "source-over", draw: (c, p) => { if (C.cdone) { p.dead = true; return; } for (const k of C.cards) acCardDraw(c, k); } });
}
// tween any card fields to new values
function acTo(k, to, ms, ease = EASE.outCubic) { const fr = {}; for (const key in to) fr[key] = k[key] ?? 0; return tween(ms, ease, (u) => { for (const key in to) k[key] = lerp(fr[key], to[key], u); }); }
const acScale = (a) => Math.max(1.4, (a.s || 1.6) * 1.25);
const acFace = (str) => (str === "J" ? { j: 1 } : { v: +str[0], s: str[1] });

// ───────── the opener every set shares: a flick, the cards spring into a fan over the Ace, then flip one by one
async function acOpen(C, faces, { deal = 320, gap = 110, stag = 120, ding = true } = {}) {
  const a = ACE(), s = acScale(a), hd = nfHand(a), n = faces.length, cx = OX(a), cy = OY(a) - (a.lift || 0) - hgt(a) * 1.28;
  acBoard(C);
  sfx("SE_manto", .3); lean(a, -7 * a.baseFlip, 140).then(() => lean(a, 0, 220)).catch(() => {});
  const ks = faces.map((f) => ({ x: hd.x, y: hd.y, r: rnd(-.6, .6), s: s * .45, f: 0, a: 1, g: 0, face: acFace(f) }));
  C.cards.push(...ks);
  // staggered: each card slides in on its own beat, overshoots a touch, then wobbles into place and nudges its neighbour
  await Promise.all(ks.map((k, i) => (async () => { await wait(i * stag); sfx("Book1", .26, 1 + i * .05);
    const off = i - (n - 1) / 2, tx = cx + off * 23 * s, ty = cy + Math.abs(off) * 3 * s, tr = off * .12;
    await acTo(k, { x: tx + 6 * s, y: ty - 5 * s, r: tr + .22, s: s * 1.06 }, deal, EASE.outCubic);
    await acTo(k, { x: tx, y: ty, r: tr - .07, s }, deal * .35, EASE.sine);
    await acTo(k, { r: tr }, deal * .3, EASE.outBack);
    const nb = ks[i - 1]; if (nb) { const r0 = nb.r; acTo(nb, { r: r0 - .06 }, 70, EASE.sine).then(() => acTo(nb, { r: r0 }, 160, EASE.outBack)).catch(() => {}); } })()));
  await wait(90);
  for (let i = 0; i < n; i++) { acTo(ks[i], { f: 1 }, 170, EASE.sine).catch(() => {}); ks[i].g = .5; acTo(ks[i], { g: 0 }, 400).catch(() => {}); await wait(gap); }
  if (ding) sfx("Bell3", .26);
  await wait(160);
  return ks;
}
const acTuneOpen = () => [T("deal", "Cards spring out (ms)", 320, 160, 700, 10), T("stag", "Slide-in stagger (ms)", 120, 40, 300, 10), T("gap", "Flip gap (ms)", 110, 40, 300, 10)];
const acO = (C) => ({ deal: tv(C, "deal"), stag: tv(C, "stag"), gap: tv(C, "gap") });
const acEnd = async (C, ks, ms = 260) => { await Promise.all(ks.map((k) => acTo(k, { a: 0, s: k.s * .7 }, ms))); };
const acDone = (C) => { C.cdone = true; };
// a hit number on the page only (the game draws its own)
const acNum = (t, n, el, o = {}) => { if (NF_PAGE) gameNum(t, n, { element: el, ...o }); };

// ───────── Magic Cards · the draw (the shared opener on its own)
def("ac_draw", { changes: [{ id: "r2-snap", re: "Remove passive_card sfx", text: "The flip snap is gone from the draw: the slides play Book1 and the flips are silent (the last one still rings Bell3 where a set uses it). The other moves keep their own card sounds." }, { id: "r1-sfx", re: "Use Book1 sfx for the sound of card movement", text: "Every card sliding out now plays Book1 (pitched up a little per card); the face-up flip kept its light snap (removed in round 3). The Card Hand HUD plays Book1 on every draw too." }, { id: "r1-stagger", re: "Add stagger motion when the cards slide into your hand", text: "Cards now slide in one after another (new slider: slide-in stagger, 120 ms), overshoot a touch, wobble back into place, and nudge the card beside them as they tuck in. This is the shared opener, so every set gets it." }], who: "keren", boss: "ace", foes: 1, name: "Magic Cards · the draw", icon: "ic_magic-cards", tag: "Plays first on every set: the cards you resolve spring out and flip",
  intro: "A flick of the wrist: the cards of the set slide out of Keren's hand one after another (a soft page-flick each), overshoot a touch and wobble into a fan over their head, then flip face up one by one, each with a soft card snap, and a ding on the last. Every set's take starts with this.",
  rules: "Only the cards you resolve show (2 to 5). The number of cards follows the set.",
  tune: [TO("n", "Cards", ["2", "3", "4", "5"], 2), ...acTuneOpen(), T("hold", "Hold after (ms)", 600, 200, 1400, 20)],
  beats: [
    { name: "Draw", note: "the cards spring into a fan and flip", run: async (C) => { const n = 2 + nfG(C, "n"); const ks = await acOpen(C, ["3D", "4C", "5H", "6S", "J"].slice(0, n), acO(C)); C.ks = ks; } },
    { name: "Settle", gate: true, note: "they hang there, then fade (the set's take carries on from here)", run: async (C) => { markGate(); await wait(tv(C, "hold")); await acEnd(C, C.ks); acDone(C); } },
  ] });

// ───────── Magic Pair: the pair wraps the weapon in the suit's element, then the free attack
def("ac_pair", { status: "approved", who: "keren", boss: "ace", foes: 1, name: "Magic Pair", icon: "ic_magic-cards", tag: "2 cards of a value · a free attack, in one of the pair's types",
  intro: "The pair flips, then the two cards slap together over Keren's hand and burst into the suit's colour, which wraps the weapon. The free attack that follows is the game's own attack animation, in that element.",
  rules: "The ◆ beat is the wrap (the free attack's own hit is the game's). The element follows your pick from the pair's suits.",
  tune: [TO("el", "Type", ["Fire (♥)", "Ice (♠)"], 0), ...acTuneOpen(), T("slap", "Slap together (ms)", 260, 120, 600, 10), T("hold", "Hold after (ms)", 260, 100, 900, 20)],
  beats: [
    { name: "Draw", note: "the pair springs out and flips", run: async (C) => { C.ks = await acOpen(C, ["5H", "5S"], acO(C)); } },
    { name: "Wrap", gate: true, note: "the cards slap together over the hand; the weapon takes the colour", run: async (C) => { const a = ACE(), hd = nfHand(a), el = nfG(C, "el") ? "ice" : "fire", rgb = acRgb(el);
      await Promise.all(C.ks.map((k) => acTo(k, { x: hd.x, y: hd.y - 10, r: 0 }, tv(C, "slap"), EASE.inCubic)));
      markGate(); sfx(el === "fire" ? "Fire1" : "Ice1", .35); sfx("passive_card", .3, .8); C.ks.forEach((k) => { k.a = 0; });
      bloom(hd, 40 * a.s, rgb, 360); sparks(hd, 12, rgb, 1); flashActor(a, `rgb(${rgb})`, 320).catch(() => {});
      addP("hit", { x: hd.x, y: hd.y, life: 1300, draw: (c, p, u) => glow(c, p.x, p.y, 26 * a.s, rgb, .7 * (1 - u)) }); acDone(C); await wait(tv(C, "hold")); } },
    ...nfSI("the free attack (the game's own attack animation, in that element)", async (C) => { const a = ACE(), t = acFoe(0), el = nfG(C, "el") ? "ice" : "fire"; await stepIn(a, t, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(t), { scale: t.s }); nfElHit(t, el, .9); hitReact(t, "normal"); acNum(t, 48, el); await wait(260); await backHome(a, { quiet: true }); }),
  ] });

// ───────── Double Trouble: two pairs, two spinning card blades, two targets
def("ac_trouble", { status: "approved", who: "keren", boss: "ace", foes: 2, name: "Double Trouble", icon: "ic_magic-cards", tag: "2 + 2 of a value · 10 + the high card (+20 at Lv 40) to up to 2 enemies",
  intro: "Two pairs flip. Each pair snaps into one spinning card blade, and the two blades whip out, one to each target, and burst in the chosen element. With Black & White the type list adds Light and Dark.",
  rules: "The ◆ beat is the first blade's hit; the second lands a beat later. The type is the same for both (book).",
  tune: [TO("el", "Type", ["Fire", "Air", "Ice", "Earth", "Light (B&W)", "Dark (B&W)"], 0), ...acTuneOpen(), T("fly", "Blade flight (ms)", 380, 200, 800, 10), T("gap2", "Second blade after (ms)", 140, 0, 500, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Draw", note: "two pairs spring out and flip", run: async (C) => { C.ks = await acOpen(C, ["6H", "6D", "3S", "3C"], acO(C)); } },
    { name: "Blades", gate: true, note: "each pair snaps into a spinning blade and flies to its target", run: async (C) => { const a = ACE(), el = ["fire", "air", "ice", "earth", "light", "dark"][nfG(C, "el")], rgb = acRgb(el);
      const pairs = [[C.ks[0], C.ks[1]], [C.ks[2], C.ks[3]]];
      await Promise.all(pairs.map(([p, q]) => { const mx = (p.x + q.x) / 2; return Promise.all([acTo(p, { x: mx, r: 0 }, 160), acTo(q, { x: mx, r: 0 }, 160)]); }));
      sfx("passive_card", .3, .8);
      await Promise.all(pairs.map(async ([p, q], i) => { await wait(i * tv(C, "gap2")); const t = acFoe(i), from = { x: p.x, y: p.y }; p.a = 0; q.a = 0; sfx("wswing", .35, 1.2);
        await fly(from, nfMid(t), { ms: tv(C, "fly"), arc: 40, spin: .55, ease: EASE.sine, draw: (c) => { c.rotate(-0); glow(c, 0, 0, 22 * a.s, rgb, .55); acCardDraw(c, { x: -4, y: 0, r: 0, s: acScale(a), f: 1, a: 1, g: 0, face: p.face }); acCardDraw(c, { x: 4, y: 0, r: .3, s: acScale(a), f: 1, a: 1, g: 0, face: q.face }); } });
        if (!i) markGate(); nfElHit(t, el); hitReact(t, "normal"); sparks(nfMid(t), 10, rgb, .9); acNum(t, 33, el); }));
      acDone(C); await wait(tv(C, "hold")); } },
  ] });

// ───────── Triple Support: three cards drift to the party and fall as chips of light
def("ac_triple", { status: "approved", who: "keren", boss: "ace", side: "ally", foes: 1, name: "Triple Support", icon: "ic_magic-cards", tag: "3 of a value · you and every ally regain HP and MP = the 3 values × 3",
  intro: "Three of a kind flips. The cards float out over the party, turn face down, and crumble into soft falling chips of gold light; heal and MP land on everyone together.",
  rules: "The ◆ beat is the heal + MP on the whole party (the numbers are the game's).",
  tune: [...acTuneOpen(), T("drift", "Drift over the party (ms)", 520, 250, 1000, 10), T("fall", "Chips fall (ms)", 600, 300, 1200, 20), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Draw", note: "three of a kind springs out and flips", run: async (C) => { C.ks = await acOpen(C, ["4H", "4D", "4S"], acO(C)); } },
    { name: "Drift", note: "the cards float out over the party", run: async (C) => { const party = [ACE(), ...nfAllies()]; sfx("Book1", .25);
      await Promise.all(C.ks.map((k, i) => { const t = party[(i + 1) % party.length], h = nfHead(t); return acTo(k, { x: h.x, y: h.y - 40, r: rnd(-.2, .2) }, tv(C, "drift"), EASE.sine); })); } },
    { name: "Chips", gate: true, note: "they crumble into falling gold chips; heal + MP on everyone", run: async (C) => { const party = [ACE(), ...nfAllies()];
      C.ks.forEach((k) => { acTo(k, { a: 0, s: k.s * 1.3 }, 300).catch(() => {}); for (let i = 0; i < 14; i++) addP("hit", { x: k.x + rnd(-14, 14), y: k.y + rnd(-8, 8), vx: rnd(-.04, .04), vy: rnd(.08, .2), life: tv(C, "fall"), draw: (c, p, u) => glow(c, p.x, p.y, 5, AC_GOLD, .9 * (1 - u)) }); });
      for (const t of party) { const pt = { x: OX(t), y: nfHead(t).y - 30 }; for (let i = 0; i < 8; i++) addP("hit", { x: pt.x + rnd(-24, 24), y: pt.y + rnd(-10, 10), vy: rnd(.1, .22), life: tv(C, "fall"), draw: (c, p, u) => glow(c, p.x, p.y, 4.5, AC_GOLD, .9 * (1 - u)) }); }
      await wait(tv(C, "fall") * .55); markGate(); sfx("Heal1", .3);
      party.forEach((t, i) => { nfHeal(t, "hp", 36); setTimeout(() => nfHeal(t, "mp", 36), 140); });
      acDone(C); await wait(tv(C, "hold") + 300); } },
  ] });

// ───────── Blinding Flush: a straight lines up, then a sweep of white (even) or black (odd) light over every enemy
def("ac_bflush", { status: "approved", who: "keren", boss: "ace", foes: 3, name: "Blinding Flush", icon: "ic_magic-cards", tag: "4 in a row · 15 + the 4 values (+20 at Lv 40) to every enemy · Light (even high) / Dark (odd)",
  intro: "The straight flips and snaps into a neat row like a hand laid on the table. The row flares and fires one wide sweep across the battlefield: white light if the high card is even, a black flash if odd. Every enemy is hit as the sweep passes.",
  rules: "The ◆ beat is the first enemy the sweep reaches. Light / Dark follows the high card.",
  tune: [TO("par", "High card", ["Even · Light", "Odd · Dark"], 0), ...acTuneOpen(), T("row", "Line up (ms)", 260, 120, 600, 10), T("sweep", "Sweep across (ms)", 520, 250, 1000, 10), T("hold", "Hold after (ms)", 460, 100, 1000, 20)],
  beats: [
    { name: "Draw", note: "the straight springs out and flips", run: async (C) => { C.ks = await acOpen(C, nfG(C, "par") ? ["4D", "5C", "6H", "7S"] : ["3D", "4C", "5H", "6S"], acO(C)); } },
    { name: "Line up", note: "the cards snap into a straight row and flare", run: async (C) => { const a = ACE(), s = acScale(a), cx = OX(a) - face(a) * 20, cy = C.ks[0].y;
      sfx("passive_card", .3, .9); await Promise.all(C.ks.map((k, i) => acTo(k, { x: cx + (i - 1.5) * 21 * s, y: cy, r: 0 }, tv(C, "row"), EASE.outBack)));
      const dark = nfG(C, "par") === 1; C.ks.forEach((k) => { k.grgb = dark ? NF_EL.dark : "255,255,230"; acTo(k, { g: 1 }, 200).catch(() => {}); }); sfx(dark ? "Darkness1" : "Flash1", .35); await wait(200); } },
    { name: "Sweep", gate: true, note: "one wide sweep crosses every enemy", run: async (C) => { const a = ACE(), dark = nfG(C, "par") === 1, el = dark ? "dark" : "light", rgb = acRgb(el), foes = nfFoes(), S = tv(C, "sweep"), x0 = OX(a), x1 = Math.min(...foes.map((f) => OX(f))) - 160, y = C.ks[0].y;
      if (dark) fdim(.35, 200); else flash("#fffbe8", .35, 40, 200);
      const band = { x: x0 }; addP("screen", { x: 0, y: 0, life: S + 300, draw: (c, p, u) => { const k = Math.min(1, p.t / S); const bx = lerp(x0, x1, EASE.sine(k)); c.globalAlpha = 1 - Math.max(0, (p.t - S) / 300);
        const g = c.createLinearGradient(bx - 220, 0, bx + 60, 0); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(.75, `rgba(${rgb},.55)`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(bx - 220, 0, 280, 2000); band.x = bx; } });
      const hit = new Set(); let first = true;
      await tween(S, EASE.lin, () => { for (const t of foes) if (!hit.has(t) && band.x <= OX(t) + 20) { hit.add(t); if (first) { markGate(); first = false; } nfElHit(t, el); hitReact(t, "normal"); acNum(t, 53, el); } });
      await acEnd(C, C.ks); acDone(C); if (dark) fdim(0, 400); await wait(tv(C, "hold")); } },
  ] });

// ───────── Magic Flush: a same-suit straight spins into a ring sigil; the suit's element rains on every enemy
def("ac_mflush", { status: "approved", who: "keren", boss: "ace", foes: 3, name: "Magic Flush", icon: "ic_magic-cards", tag: "4 in a row, one suit · 25 + the 4 values (+20 at Lv 40) to every enemy · the suit's type",
  intro: "Four cards of one suit flip, rise over the enemies and spin into a ring sigil in the suit's colour. The ring flares, and the element comes down on every enemy: embers for ♥, ice shards for ♠, wind blades for ♦, rocks for ♣.",
  rules: "The ◆ beat is the rain's first impact. The element follows the suit (your deck's pairing).",
  tune: [TO("suit", "Suit", ["♥ Fire", "♠ Ice", "♦ Air", "♣ Earth"], 0), ...acTuneOpen(), T("rise", "Rise to the ring (ms)", 520, 250, 1000, 10), T("spin", "Ring spins (ms)", 620, 300, 1400, 20), T("rain", "Rain (ms)", 520, 250, 1000, 10), T("hold", "Hold after (ms)", 460, 100, 1000, 20)],
  beats: [
    { name: "Draw", note: "the four cards spring out and flip", run: async (C) => { const su = "HSDC"[nfG(C, "suit")]; C.ks = await acOpen(C, ["2", "3", "4", "5"].map((v) => v + su), acO(C)); } },
    { name: "Ring", note: "they rise over the enemies and spin into a ring", run: async (C) => { const su = "HSDC"[nfG(C, "suit")], el = AC_SUIT[su].el, rgb = acRgb(el), foes = nfFoes(), cx = foes.reduce((s, f) => s + OX(f), 0) / foes.length, cy = Math.min(...foes.map((f) => nfHead(f).y)) - 90, R = 70;
      C.ring = { cx, cy, R }; sfx("Magic1", .3);
      await Promise.all(C.ks.map((k, i) => acTo(k, { x: cx + Math.cos(i * Math.PI / 2) * R, y: cy + Math.sin(i * Math.PI / 2) * R * .45, r: 0 }, tv(C, "rise"), EASE.sine)));
      C.ks.forEach((k) => { k.grgb = rgb; k.g = .7; });
      addP("field", { x: cx, y: cy, life: tv(C, "spin") + tv(C, "rain") + 300, draw: (c, p, u) => { c.save(); c.translate(p.x, p.y); c.scale(1, .45); c.strokeStyle = `rgba(${rgb},${.8 * (1 - u)})`; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.stroke(); c.restore(); glow(c, p.x, p.y, R * 1.2, rgb, .35 * (1 - u)); } });
      const S = tv(C, "spin"); await tween(S, EASE.in, (u) => { const an = u * Math.PI * 3; C.ks.forEach((k, i) => { const b = an + i * Math.PI / 2; k.x = cx + Math.cos(b) * R; k.y = cy + Math.sin(b) * R * .45; k.r = Math.sin(b) * .3; }); }); } },
    { name: "Rain", gate: true, note: "the suit's element comes down on every enemy", run: async (C) => { const su = "HSDC"[nfG(C, "suit")], el = AC_SUIT[su].el, rgb = acRgb(el), foes = nfFoes(), R = tv(C, "rain");
      flash(`rgb(${rgb})`, .25, 30, 200); sfx(NF_SFX[el], .35); C.ks.forEach((k) => acTo(k, { a: 0, s: k.s * 1.4 }, 260).catch(() => {}));
      foes.forEach((t) => { for (let i = 0; i < 9; i++) addP("hit", { x: OX(t) + rnd(-50, 50), y: C.ring.cy + rnd(-20, 20), vy: rnd(.7, 1.1), vx: rnd(-.05, .05), life: R * rnd(.7, 1), draw: (c, p, u) => { glow(c, p.x, p.y, 9, rgb, .9 * (1 - u * .5)); glow(c, p.x, p.y, 3, "255,255,240", 1 - u); } }); });
      await wait(R * .6); markGate(); shake(6, 240);
      for (const [i, t] of foes.entries()) { setTimeout(() => { nfElHit(t, el); hitReact(t, "normal"); acNum(t, 59, el); }, i * 70); }
      await wait(R * .4); acDone(C); await wait(tv(C, "hold")); } },
  ] });

// ───────── Full Status: five cards spin like a roulette wheel; even = a cleanse wave, odd = a hex on every enemy
def("ac_full", { status: "approved", who: "keren", boss: "ace", foes: 3, name: "Full Status", icon: "ic_magic-cards", tag: "3 + 2 of a value · 2 of Dazed / Shaken / Slow / Weak: allies recover (even high) or every enemy suffers (odd)",
  intro: "The full house flips, then the five cards whirl around Keren like a roulette wheel (the reel sound), slow down and stop with the high card on top. Even: a soft cleanse wave rolls over the party. Odd: violet sigils fly to every enemy and the two status cues land.",
  rules: "The ◆ beat is the cleanse or the statuses landing. The two statuses are your pick (this take shows Dazed + Slow).",
  tune: [TO("par", "High card", ["Odd · enemies suffer", "Even · allies recover"], 0), ...acTuneOpen(), T("wheel", "Wheel spins (ms)", 1100, 500, 2200, 20), T("hold", "Hold after (ms)", 460, 100, 1000, 20)],
  beats: [
    { name: "Draw", note: "the full house springs out and flips", run: async (C) => { C.ks = await acOpen(C, nfG(C, "par") ? ["6H", "6D", "6C", "2S", "2H"] : ["5H", "5D", "5C", "2S", "2H"], acO(C)); } },
    { name: "Wheel", note: "the cards whirl like a roulette wheel and stop", run: async (C) => { const a = ACE(), cx = OX(a), cy = nfMid(a).y - 10, R = 62, Wm = tv(C, "wheel");
      sfx("fastReel", .3, 1, Wm * .6); setTimeout(() => sfx("slowReel", .3, 1, Wm * .5), Wm * .55);
      await tween(Wm, EASE.outCubic, (u) => { const an = u * Math.PI * 6; C.ks.forEach((k, i) => { const b = an + (i * 2 * Math.PI) / 5 - Math.PI / 2; k.x = cx + Math.cos(b) * R; k.y = cy + Math.sin(b) * R * .5 - 30; k.r = 0; }); });
      sfx("Dice", .3); C.ks[0].grgb = AC_GOLD; acTo(C.ks[0], { g: 1, s: C.ks[0].s * 1.25 }, 200).catch(() => {}); await wait(220); } },
    { name: "Outcome", gate: true, note: "even: a cleanse wave on the party · odd: a hex on every enemy", run: async (C) => { const a = ACE(); acEnd(C, C.ks).catch(() => {});
      if (nfG(C, "par")) { markGate(); ring(center(a), { rgb: "220,255,240", r0: 20, r1: 520, ms: 600 }); sfx("Saint1", .3); for (const t of [a, ...nfAllies()]) { setTimeout(() => nfHeal(t, "cure"), 120); } await wait(700); }
      else { const foes = nfFoes(); sfx("Darkness2", .3); await Promise.all(foes.map((t, i) => (async () => { await wait(i * 70); await nfFly(nfHead(a), nfHead(t), { ms: 360, arc: 60, rgb: NF_EL.dark, r: 6 }); })()));
        markGate(); for (const t of foes) { nfStatus(t, "dazed").catch(() => {}); setTimeout(() => nfStatus(t, "slow").catch(() => {}), 380); } await wait(900); }
      acDone(C); await wait(tv(C, "hold")); } },
  ] });

// ───────── Jackpot: four reels spin and lock (ding ding ding ding), then a gold coin shower and a full refill
def("ac_jackpot", { status: "approved", who: "keren", boss: "ace", side: "ally", foes: 1, name: "Jackpot", icon: "ic_magic-cards", tag: "4 of a value, no joker · you and every ally recover 777 HP and 777 MP; KO'd PCs stand up",
  intro: "The four cards line up over the party and spin like slot reels (the reel sound), then lock one by one, each with a ding. On the fourth lock the row flares gold, the gacha fanfare plays, and gold coins rain over the party as everyone is healed and refilled.",
  rules: "The ◆ beat is the refill. 777 is capped by max HP / MP, so the numbers shown are what each PC really gets.",
  tune: [...acTuneOpen(), T("spin", "Reels spin (ms)", 900, 400, 2000, 20), T("lock", "Lock gap (ms)", 260, 120, 600, 10), T("rain", "Coin rain (ms)", 1100, 500, 2000, 20), T("hold", "Hold after (ms)", 500, 100, 1200, 20)],
  beats: [
    { name: "Draw", note: "the four cards spring out and flip", run: async (C) => { C.ks = await acOpen(C, ["7D", "7C", "7H", "7S"], { ...acO(C), ding: false }); } },
    { name: "Reels", note: "they line up and spin like slot reels, then lock one by one", run: async (C) => { const a = ACE(), s = acScale(a) * 1.3, cx = OX(a) - face(a) * 50, cy = nfHead(a).y - 70;
      await Promise.all(C.ks.map((k, i) => acTo(k, { x: cx + (i - 1.5) * 26 * s, y: cy, r: 0, s }, 300, EASE.outBack)));
      sfx("fastReel", .32, 1, tv(C, "spin") + 3 * tv(C, "lock"));
      const real = C.ks.map((k) => k.face), locked = [false, false, false, false]; let tick = 0;
      const spin = (async () => { while (!locked[3]) { tick++; C.ks.forEach((k, i) => { if (locked[i]) return; k.face = { v: 1 + ((tick + i * 3) % 7), s: "DCHS"[(tick + i) % 4] }; k.f = 1; k.y = cy + (tick % 2 ? 2 : -2); }); await wait(55); } })();
      await wait(tv(C, "spin"));
      for (let i = 0; i < 4; i++) { locked[i] = true; const k = C.ks[i]; k.face = real[i]; k.y = cy; k.grgb = AC_GOLD; k.g = 1; acTo(k, { g: .4 }, 300).catch(() => {}); squashCard(k); sfx("Bell3", .3, 1 + i * .06); await wait(tv(C, "lock")); }
      await spin; } },
    { name: "Payout", gate: true, note: "the row flares gold; coins rain on the party; full heal + MP", run: async (C) => { const a = ACE(), party = [a, ...nfAllies()];
      C.ks.forEach((k) => acTo(k, { g: 1 }, 160).catch(() => {})); sfx("GachaSSR", .35); flash("#fff3c4", .45, 40, 260); impactRays({ x: C.ks[1].x + 13, y: C.ks[0].y }, 14, 20, 260, 420, AC_GOLD);
      const Rn = tv(C, "rain"); sfx("Coin", .35);
      for (const t of party) for (let i = 0; i < 10; i++) addP("hit", { x: OX(t) + rnd(-40, 40), y: nfHead(t).y - rnd(80, 180), vy: rnd(.25, .4), life: Rn * rnd(.6, 1), ph: rnd(0, 6), comp: "source-over", draw: (c, p, u) => { const w = 5 * Math.abs(Math.cos(p.t / 70 + p.ph)) + 1; c.globalAlpha = 1 - Math.max(0, (u - .75) / .25); c.fillStyle = "#e8b83a"; c.beginPath(); c.ellipse(p.x, p.y, w, 6, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = "#fff2b0"; c.beginPath(); c.ellipse(p.x - w * .25, p.y - 1.5, w * .4, 2, 0, 0, Math.PI * 2); c.fill(); } });
      await wait(Rn * .4); markGate(); sfx("Recovery", .3);
      const hp = [96, 120, 64, 140], mp = [70, 55, 90, 40]; party.forEach((t, i) => { nfHeal(t, "hp", hp[i % 4]); setTimeout(() => nfHeal(t, "mp", mp[i % 4]), 160); });
      await wait(Rn * .6); await acEnd(C, C.ks, 360); acDone(C); await wait(tv(C, "hold")); } },
  ] });
function squashCard(k) { const s0 = k.s; tween(260, EASE.lin, (u) => { k.s = s0 * (1 + .18 * Math.sin(u * Math.PI) * (1 - u)); }).catch(() => {}); }

// ───────── Forbidden Monarch: the screen dims, four cards pin a seal, the joker grows into a crowned shadow, pillars fall
def("ac_monarch", { status: "approved", changes: [{ id: "r1-fx", re: "Increase the explosion and impact VFX budget, more particle fx (ultimate move)", text: "Bigger finish: gold and violet motes stream from the 4 seal cards into the crown while a ring closes on it; on the hit, beams fire from the crown to each enemy, then each enemy gets twice the rays, a bloom, 26 sparks, 18 shards, two ground rings, a crack and a dust burst; a second shockwave crosses the whole seal and 40 embers drift up. Bigger flash and shake, Explosion2 + Thunder9 under the pillar sound." }], who: "keren", boss: "ace", foes: 3, name: "Forbidden Monarch", icon: "ic_forbidden-monarch", tag: "Forbidden Rite · 4 of a value + 1 joker · 777 to every enemy, Light (even) / Dark (odd) · a boss takes at most 25% of its max HP",
  intro: "The screen dims and an ominous bell tolls. The four cards fly out and pin the corners of a seal around the enemies, joined by thin lines of light. The joker rises behind them and grows huge, then turns over: its face is a crowned shadow with gold eyes. Pillars of light (even) or darkness (odd) crash down on every enemy at once. No cut-in: those stay for Zero Power and crits.",
  rules: "Round 2: bigger finish (crown charge, beams, double shockwave, shards, cracks, embers). The ◆ beat is the pillars. The first enemy here plays a boss: it shows the capped number (456 = 25% of Fafnir's 1824); the others take 777.",
  tune: [TO("par", "The 4 cards", ["Odd (7s) · Dark", "Even (6s) · Light"], 0), ...acTuneOpen(), T("pin", "Cards pin the seal (ms)", 520, 250, 1000, 10), T("grow", "Joker grows (ms)", 900, 400, 1800, 20), T("pillar", "Pillars (ms)", 700, 300, 1400, 20), T("hold", "Hold after (ms)", 700, 200, 1500, 20)],
  beats: [
    { name: "Draw", note: "four of a kind and the joker spring out and flip", run: async (C) => { const v = nfG(C, "par") ? "6" : "7"; C.ks = await acOpen(C, [v + "D", v + "C", v + "H", v + "S", "J"], { ...acO(C), ding: false }); } },
    { name: "Seal", note: "the screen dims; four cards pin a seal around the enemies", run: async (C) => { const foes = nfFoes(), xs = foes.map((f) => OX(f)), ys = foes.map((f) => OY(f)), x0 = Math.min(...xs) - 90, x1 = Math.max(...xs) + 90, y0 = Math.min(...foes.map((f) => nfHead(f).y)) - 40, y1 = Math.max(...ys) + 20;
      fdim(.55, 500); sfx("Bell1", .4); C.seal = { x0, x1, y0, y1 };
      const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      await Promise.all(C.ks.slice(0, 4).map((k, i) => (async () => { await wait(i * 80); sfx("wswing", .3, 1.3); await acTo(k, { x: corners[i][0], y: corners[i][1], r: (i % 2 ? .2 : -.2) }, tv(C, "pin"), EASE.sine); k.grgb = AC_GOLD; k.g = .8; sfx("passive_card", .3, .7); })()));
      const rgb = nfG(C, "par") ? "255,244,190" : NF_EL.dark;
      addP("field", { x: 0, y: 0, life: tv(C, "grow") + tv(C, "pillar") + 800, draw: (c, p, u) => { c.strokeStyle = `rgba(${rgb},${.7 * Math.min(1, p.t / 300) * (1 - Math.max(0, (u - .8) / .2))})`; c.lineWidth = 2; c.beginPath(); corners.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.moveTo(x1, y0); c.lineTo(x0, y1); c.stroke(); } });
      await wait(200); } },
    { name: "Monarch", note: "the joker rises behind them, grows huge and turns into a crowned shadow", run: async (C) => { const j = C.ks[4], S = C.seal, G = tv(C, "grow"), cx = (S.x0 + S.x1) / 2, cy = S.y0 - 40;
      sfx("Darkness3", .3); await acTo(j, { x: cx, y: cy, r: 0, s: j.s * 2.2 }, G * .45, EASE.sine);
      sfx("Stare", .35); await acTo(j, { f: 0 }, 160); j.face = { m: 1 }; j.grgb = "190,110,255";
      // motes from the four corner cards stream into the crown, the seal brightens
      C.ks.slice(0, 4).forEach((k, i) => { for (let m = 0; m < 7; m++) setTimeout(() => nfFly({ x: k.x, y: k.y }, { x: cx, y: cy }, { ms: 380, arc: rnd(-40, 40), rgb: m % 2 ? AC_GOLD : "190,110,255", r: 4 }).catch(() => {}), i * 40 + m * 55); });
      ring({ x: cx, y: cy }, { rgb: "190,110,255", r0: 140, r1: 20, ms: G * .55, sy: 1, w: 3, layer: "screen" });
      await acTo(j, { f: 1, s: j.s * 2.6, g: 1 }, G * .55, EASE.outCubic); shake(4, 300);
      bloom({ x: cx, y: cy }, 90 * j.s / 3, "190,110,255", 420); sfx("Magic1", .3, .8); } },
    { name: "Pillars", gate: true, note: "pillars of light or darkness crash on every enemy", run: async (C) => { const foes = nfFoes(), light = nfG(C, "par") === 1, el = light ? "light" : "dark", rgb = light ? "255,244,190" : NF_EL.dark, P = tv(C, "pillar");
      sfx(light ? "Saint3" : "Darkness4", .4); sfx("Crash", .3);
      for (const t of foes) addP("screen", { x: OX(t), y: OY(t), life: P + 200, draw: (c, p, u) => { const a = Math.sin(Math.min(1, u * 1.4) * Math.PI); const w = wid(t) * .55 * (1 + u * .3); const g = c.createLinearGradient(p.x - w, 0, p.x + w, 0); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(.5, `rgba(${rgb},${.85 * a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(p.x - w, 0, w * 2, p.y + 10); glow(c, p.x, p.y, w * 1.6, rgb, .7 * a); } });
      // the crown fires: a beam from the joker down to each enemy just before the pillars land
      const j = C.ks[4]; foes.forEach((t) => addP("screen", { x: 0, y: 0, life: P * .45, draw: (c, p, u) => { const a = 1 - u; c.strokeStyle = `rgba(${rgb},${.9 * a})`; c.lineWidth = 6 * (1 - u) + 1; c.beginPath(); c.moveTo(j.x, j.y); c.lineTo(OX(t), nfMid(t).y); c.stroke(); glow(c, OX(t), nfMid(t).y, 40, rgb, .6 * a); } }));
      await wait(P * .3); markGate(); flash(light ? "#fffbe0" : "#2a0a3a", .6, 30, 360); shake(18, 700); sfx("Explosion2", .4); sfx("Thunder9", .25);
      foes.forEach((t, i) => { const m = nfMid(t), g = { x: OX(t), y: OY(t) };
        nfElHit(t, el, 1.6); impactRays(m, 18, 20, 320, 460, rgb); impactRays(m, 8, 10, 180, 300, "255,255,255"); bloom(m, 140 * t.s / 1.6, rgb, 520);
        sparks(m, 26, light ? AC_GOLD : "190,110,255", 1.3); shards("hit", m, rgb, 18, .7);
        ring(g, { rgb, r0: 20, r1: 260 * t.s / 1.6, ms: 700, w: 8 }); ring(g, { rgb: AC_GOLD, r0: 10, r1: 160 * t.s / 1.6, ms: 520, w: 4 });
        crack(g, 1.2 * t.s / 1.6); dustBurst(g, { n: 20, s: 1.3, rgb: light ? "230,220,180" : "90,60,110" });
        hitReact(t, "heavy"); acNum(t, i === 0 ? 456 : 777, el, { weak: false }); });
      // a second, softer shockwave across the whole seal, then embers drift up
      setTimeout(() => { const S = C.seal, sc = { x: (S.x0 + S.x1) / 2, y: S.y1 }; ring(sc, { rgb, r0: 40, r1: (S.x1 - S.x0) * .9, ms: 800, w: 10 }); shake(8, 360); sfx("Crash", .2, .8); }, 260);
      for (let e = 0; e < 40; e++) { const t = foes[e % foes.length]; setTimeout(() => addP("field", { x: OX(t) + rnd(-60, 60), y: OY(t) - rnd(0, 40), vy: -rnd(.04, .12), vx: rnd(-.03, .03), life: rnd(900, 1600), draw: (c, p, u) => glow(c, p.x, p.y, 5 + 4 * (1 - u), light ? AC_GOLD : "190,110,255", .8 * (1 - u)) }), e * 25); }
      await wait(P * .7); C.ks.forEach((k) => acTo(k, { a: 0 }, 400).catch(() => {})); fdim(0, 600); await wait(tv(C, "hold")); acDone(C); } },
  ] });

// ───────── Trap Card: after a foe acts, a face-down card snaps up from the floor in front of it and flips
def("ac_trap", { status: "approved", who: "keren", boss: "ace", foes: 1, name: "Trap Card", icon: "ic_trap-card", tag: "After an enemy acts · the bottom card flips · joker or your suit = a free spell (≤ SL × 5 MP)",
  intro: "Right after the enemy's action ends, a face-down card snaps up out of the floor in front of it with a little dust puff, and flips. A match (your armed suit or a joker) flares gold with a ding, and the free spell follows (its own animation). A miss goes grey and flutters back to Keren's discard pile.",
  rules: "The ◆ beat is the flip. The free spell is the spell's own animation (stand-in: an Ice spell).",
  tune: [TO("res", "Card", ["Match (♥, armed ♥)", "Miss (♣)"], 0), T("rise", "Snap up (ms)", 260, 120, 600, 10), T("flip", "Flip (ms)", 220, 100, 500, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    ...nfSI("the enemy's action (its own animation)", async (C) => { const t = acFoe(0), v = nfAllies()[0]; await stepIn(t, v, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(v), { scale: v.s }); hitReact(v, "normal"); gameNum(v, 22); await wait(240); await backHome(t, { quiet: true }); }),
    { name: "Snap up", note: "a face-down card springs out of the floor in front of the foe", run: async (C) => { const t = acFoe(0), a = ACE(), s = acScale(a) * 1.3, x = OX(t) + face(t) * wid(t) * .55, y = OY(t);
      acBoard(C); const k = { x, y: y + 10, r: 0, s: s * .4, f: 0, a: 0, g: 0, face: nfG(C, "res") ? { v: 4, s: "C" } : { v: 2, s: "H" } }; C.cards.push(k); C.k = k;
      sfx("jump1", .3); dustBurst({ x, y }, { n: 10, s: .8 }); await acTo(k, { y: y - hgt(t) * .55, s, a: 1 }, tv(C, "rise"), EASE.outBack); } },
    { name: "Flip", gate: true, note: "it flips: a gold flare and a ding on a match; grey on a miss", run: async (C) => { const k = C.k, miss = nfG(C, "res") === 1, F = tv(C, "flip");
      sfx("passive_card", .35); await acTo(k, { f: 1 }, F, EASE.sine); markGate();
      if (!miss) { k.grgb = AC_GOLD; sfx("Bell3", .32); acTo(k, { g: 1 }, 160).catch(() => {}); ring({ x: k.x, y: k.y }, { rgb: AC_GOLD, r0: 10, r1: 90, ms: 420 }); sparks({ x: k.x, y: k.y }, 12, AC_GOLD, .9); await wait(380); await acTo(k, { a: 0, s: k.s * 1.4 }, 260); }
      else { sfx("Book1", .3); acTo(k, { a: .55 }, 200).catch(() => {}); const a = ACE(); await wait(260); await acTo(k, { x: OX(a) - face(a) * 30, y: nfMid(a).y, r: 1.4, a: 0, s: k.s * .5 }, 520, EASE.sine); }
      acDone(C); await wait(tv(C, "hold")); } },
    ...nfSI("the free spell (its own animation; Ice here)", async (C) => { if (nfG(C, "res") === 1) return; const t = acFoe(0); await wait(120); nfElHit(t, "ice"); hitReact(t, "normal"); gameNum(t, 41, { element: "ice" }); await wait(300); }),
  ] });

// ───────── Card Vanguard · set: one card flicked face down to hover at the Ace's side
const acVgSpot = (a) => ({ x: OX(a) + face(a) * wid(a) * .62, y: nfMid(a).y - 4 });
function acVgHover(C, k, a) { C.vgOn = true; (async () => { let t0 = 0; while (C.vgOn && !C.cdone) { t0 += 40; const sp = acVgSpot(a); k.x = sp.x; k.y = sp.y + Math.sin(t0 / 260) * 4; k.r = Math.sin(t0 / 520) * .08; await wait(40); } })().catch(() => {}); }
def("ac_vg_set", { status: "approved", who: "keren", boss: "ace", foes: 1, name: "Card Vanguard · set", icon: "ic_card-vanguard", tag: "Heroic · an action: a card from your hand goes face down as a vanguard (up to 3), you draw 1",
  intro: "Keren flicks one card face down; it spins out and settles hovering at their side like a small shield, bobbing gently, with a gold glint along its edge. It stays there (the game keeps it as a lasting look) until it's revealed.",
  rules: "The ◆ beat is the card settling. The lasting hover is the vanguard's look for as long as it's in play.",
  tune: [T("flick", "Flick out (ms)", 360, 150, 800, 10), T("hold", "Hover shown (ms)", 1200, 400, 3000, 50)],
  beats: [
    { name: "Flick", note: "one card spins out face down", run: async (C) => { const a = ACE(), s = acScale(a) * 1.15, hd = nfHand(a); acBoard(C);
      const k = { x: hd.x, y: hd.y, r: 0, s: s * .5, f: 0, a: 1, g: 0, face: { v: 4, s: "H" } }; C.cards.push(k); C.k = k;
      sfx("SE_manto", .3); lean(a, -6 * a.baseFlip, 140).then(() => lean(a, 0, 200)).catch(() => {}); sfx("passive_card", .32);
      const sp = acVgSpot(a); await acTo(k, { x: sp.x, y: sp.y, s, r: Math.PI * 2 }, tv(C, "flick"), EASE.outBack); k.r = 0; } },
    { name: "Settle", gate: true, note: "it settles and hovers at their side, glinting", run: async (C) => { const a = ACE(), k = C.k; markGate(); sfx("Equip1", .25); k.grgb = AC_GOLD; k.g = .9; acTo(k, { g: .15 }, 500).catch(() => {}); acVgHover(C, k, a);
      await wait(tv(C, "hold")); C.vgOn = false; await acTo(k, { a: 0 }, 300); acDone(C); } },
  ] });

// ───────── Card Vanguard · block: the hit lands on the hovering card; it flips, shatters, the hit fizzles, MP flows back
def("ac_vg_block", { status: "approved", who: "keren", boss: "ace", foes: 1, name: "Card Vanguard · block", icon: "ic_card-vanguard", tag: "When you'd take damage: reveal a vanguard · joker or matching suit = no damage, gain that much MP",
  intro: "A vanguard hovers at Keren's side. The foe's fire attack flies in and hits the card instead: it flips (4♥, a match), flares red, and shatters into red shards. The hit fizzles into smoke with no number, and blue MP motes stream back into Keren.",
  rules: "The ◆ beat is the shatter (no damage). The MP number is the game's. A non-matching reveal plays only the flip; the hit then lands as usual.",
  tune: [T("shot", "Foe's attack flight (ms)", 420, 200, 900, 10), T("flip", "Flip (ms)", 180, 80, 400, 10), T("motes", "MP flows back (ms)", 600, 300, 1200, 20), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Vanguard", note: "the vanguard is already hovering (its lasting look)", run: async (C) => { const a = ACE(), s = acScale(a) * 1.15, sp = acVgSpot(a); acBoard(C);
      const k = { x: sp.x, y: sp.y, r: 0, s, f: 0, a: 1, g: .15, grgb: AC_GOLD, face: { v: 4, s: "H" } }; C.cards.push(k); C.k = k; acVgHover(C, k, a); await wait(500); } },
    ...nfSI("the foe's fire attack flies in (its own animation)", async (C) => { const t = acFoe(0), k = C.k; sfx("Fire1", .3); await nfFly(nfMid(t), { x: k.x, y: k.y }, { ms: tv(C, "shot"), arc: 30, rgb: NF_EL.fire, r: 8 }); }),
    { name: "Block", gate: true, note: "it flips to 4♥, flares red and shatters; the hit fizzles", run: async (C) => { const a = ACE(), k = C.k; C.vgOn = false;
      sfx("passive_card", .35); await acTo(k, { f: 1 }, tv(C, "flip"), EASE.sine); markGate(); k.grgb = NF_EL.fire; k.g = 1; sfx("Break", .35); sfx("Ice2", .2, 1.3);
      shards("hit", { x: k.x, y: k.y }, NF_EL.fire, 16, .9); acTo(k, { a: 0, s: k.s * 1.3 }, 180).catch(() => {}); for (let i = 0; i < 8; i++) addP("hit", { x: k.x + rnd(-10, 10), y: k.y + rnd(-10, 10), vy: -rnd(.03, .08), life: 700, draw: (c, p, u) => glow(c, p.x, p.y, 12, "120,110,100", .5 * (1 - u)) });
      await wait(240); } },
    { name: "MP back", note: "blue motes stream into Keren", run: async (C) => { const a = ACE(), k = C.k, M = tv(C, "motes"); sfx("Absorb2", .3);
      for (let i = 0; i < 12; i++) setTimeout(() => nfFly({ x: k.x + rnd(-12, 12), y: k.y + rnd(-12, 12) }, nfMid(a), { ms: M * .6, arc: rnd(-30, 30), rgb: "120,180,255", r: 3.5 }).catch(() => {}), i * (M / 24));
      await wait(M * .7); nfHeal(a, "mp", 64); acDone(C); await wait(tv(C, "hold")); } },
  ] });

// ───────── Double or Nothing: a coin toss over the Ace's head before the roll
def("ac_don", { status: "approved", who: "keren", boss: "ace", foes: 1, name: "Double or Nothing", icon: "ic_double-or-nothing", tag: "Declared before the check · crit = damage ×2 · any other success = a miss",
  intro: "Before the roll, Keren flips a coin high over their head. Crit: it lands in their hand with a gold flash and a ding, and the hit lands with a second golden burst (the crit number, doubled). Anything else: the coin clinks to the floor and the attack whiffs past.",
  rules: "The coin plays at the declare (before the roll). The ◆ beat is the result on the hit. The attack itself is the game's (stand-in).",
  tune: [TO("res", "Roll", ["Critical (×2)", "Any other result (miss)"], 0), T("toss", "Coin in the air (ms)", 620, 300, 1200, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Coin", note: "a coin flips high over the head", run: async (C) => { const a = ACE(), hd = nfHand(a), top = { x: OX(a), y: nfHead(a).y - 90 }, crit = nfG(C, "res") === 0, Tm = tv(C, "toss");
      sfx("Coin", .4); const coin = (c, p) => { c.rotate(-p.ang); const w = 7 * Math.abs(Math.cos(p.t / 45)) + 1; glow(c, 0, 0, 16, AC_GOLD, .5); c.globalCompositeOperation = "source-over"; c.fillStyle = "#e8b83a"; c.beginPath(); c.ellipse(0, 0, w, 8, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = "#8a5a10"; c.lineWidth = 1.2; c.stroke(); };
      await fly(hd, top, { ms: Tm * .5, ease: EASE.out, draw: coin });
      if (crit) { await fly(top, hd, { ms: Tm * .5, ease: EASE.in, draw: coin }); sfx("Bell3", .32); bloom(hd, 30 * a.s, AC_GOLD, 320); sparks(hd, 10, AC_GOLD, .8); }
      else { await fly(top, { x: OX(a) + face(a) * 30, y: OY(a) }, { ms: Tm * .55, ease: EASE.in, draw: coin }); sfx("Coin", .25, .7); dustBurst({ x: OX(a) + face(a) * 30, y: OY(a) }, { n: 5, s: .5 }); } } },
    ...nfSI("the attack (the game's own animation)", async (C) => { const a = ACE(), t = acFoe(0); await stepIn(a, t, 380, "DashA"); sfx(nfG(C, "res") ? "Evasion1" : "wslash", .45); if (!nfG(C, "res")) clip("006_slash_physical", center(t), { scale: t.s }); }),
    { name: "Result", gate: true, note: "crit: a second golden burst, doubled · otherwise: a whiff", run: async (C) => { const a = ACE(), t = acFoe(0); markGate();
      if (nfG(C, "res") === 0) { await wait(80); sfx("Flash2", .35); bloom(center(t), 60 * t.s, AC_GOLD, 420); impactRays(center(t), 12, 20, 220, 360, AC_GOLD); hitReact(t, "heavy"); if (NF_PAGE) gameNum(t, 112, { crit: true }); }
      else { if (NF_PAGE) gameNum(t, 0, { kind: "miss" }); }
      await wait(260); await backHome(a, { quiet: true }); await wait(tv(C, "hold")); } },
  ] });
