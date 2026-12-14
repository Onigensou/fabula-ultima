// ═════════ Illusionist · Orator · Tinkerer — class action animations. HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover (WA, ORC, foeList, bbResults, bbLand, bbFx, tracer, reticle …).
// Illusionist: the phantasm is the class's ghostly violet copy of the caster (the approved "mirage" look) or, for Keren, her Fox fire.
// Orator: no floating words; speech is sound-wave rings. Tinkerer: gunpowder + magitech (white-gold tracers, orange blasts,
// cyan holo tech, green gas, grey smoke that hangs after every shot), from the FFXIV Dawntrail Machinist frames.
// No floating text. Numbers, MISS and statuses are the game's own.
Object.assign(GROUPS, { ill: "Illusionist", ora: "Orator", tin: "Tinkerer · Gadgets" });
const IL_VIO = "185,140,255", IL_PALE = "238,226,255", IL_FOX = "255,111,180", IL_HEAL = "110,230,140", IL_MANA = "90,175,255", IL_WHITE = "255,250,235";
const OR_RED = "255,80,70", OR_GOLD = "255,206,110", OR_WARM = "255,236,190";
const TK_TEAL = "90,225,200", TK_CYAN = "120,225,255", TK_FIRE = "255,150,60", TK_SMOKE = "150,140,130", TK_TRACE = "255,238,195", TK_LOCK = "255,60,60";
const IL_PAGE = typeof CASTER === "undefined";
// game host hooks (ilt/game.js): IL_NT = how many of the game's targets are the action's own (the rest are the field's phantasm
// tokens); null on the page. ilHome = where a phantasm settles (an existing phantasm's own spot in the game).
let IL_NT = null;
const ilFoes = () => (IL_NT != null ? TARGETS.slice(0, IL_NT) : foeList());
const ilHome = (C, a) => C.home || ilSpot(a, 0);

// ───────── Phantasms
const IL_SKINS = ["Class default: a ghostly copy of the caster", "Keren: her Fox fire"];
const TS = () => TO("skin", "Phantasm look", IL_SKINS, 0);
const ilFox = (C) => tv(C, "skin") === 1;
const ilHue = (C) => (ilFox(C) ? IL_FOX : IL_VIO);
const IL_MIRAGE = "grayscale(1) sepia(1) saturate(4) hue-rotate(225deg) brightness(1.35) drop-shadow(0 0 8px #b98cff)";
const IL_SPLIT_R = "grayscale(1) sepia(1) saturate(8) hue-rotate(-50deg)", IL_SPLIT_C = "grayscale(1) sepia(1) saturate(8) hue-rotate(140deg)";
// one phantasm standing at feet point (x, y). op = start opacity. Returns { x, y, h, set, move, fade, remove, mid }
function ilMake(C, a, x, y, { op = 0, s = 1, under = false } = {}) {
  const lay = under ? $("fground") : $("ffx"), sc = tokenScaleAt(y) / (a.s || 1) * s, L = [], P = { x, y };
  if (ilFox(C)) { const h = hgt(a) * .62 * sc; P.h = h;
    L.push([sprite(M.sprites.foxfire, lay, { x, y, h, filter: "drop-shadow(0 0 10px #ff6fb4)", opacity: op, z: 3500 }), 0, 1]);
    L.push([sprite(M.sprites.foxfire, lay, { x, y, h, blend: "screen", opacity: op * .35, z: 3501 }), 0, .35]); }
  else { const h = hgt(a) * sc; P.h = h;
    L.push([battlerCopy(a, lay, x, y, { h, filter: IL_MIRAGE, opacity: op * .78, z: 3500 }), 0, .78]);
    L.push([battlerCopy(a, lay, x, y, { h, filter: IL_SPLIT_R, blend: "screen", opacity: op * .32, z: 3501 }), -5, .32]);
    L.push([battlerCopy(a, lay, x, y, { h, filter: IL_SPLIT_C, blend: "screen", opacity: op * .32, z: 3501 }), 5, .32]); }
  for (const [s2, dx] of L) if (dx) s2.set({ ox: dx });
  P.set = (p) => { for (const [s2] of L) s2.set(p); if (p.x != null) P.x = p.x; if (p.y != null) P.y = p.y; };
  P.move = (x2, y2, ms, ease = EASE.quad, hop = 0) => { P.x = x2; P.y = y2; return Promise.all(L.map(([s2]) => s2.move(x2, y2, ms, ease, hop))); };
  P.fade = (to, ms) => Promise.all(L.map(([s2, , k]) => s2.fade(to * k, ms)));
  P.remove = () => { for (const [s2] of L) s2.remove(); };
  P.mid = () => ({ x: P.x, y: P.y - P.h * .5 });
  return P; }
// where phantasm i stands: in front of the caster (the approved Multi Shatter spots)
function ilSpot(a, i) { const o = [[0, 0], [110, -120], [15, 130]][i % 3], b = { x: OX(a) + face(a) * wid(a) * 1.15, y: OY(a) };
  return { x: b.x + face(a) * o[0] * a.s, y: b.y + o[1] * a.s * .55 }; }
// the approved cast: step out 46, Magic4, a violet (pink for Fox fire) circle at the feet, a hold
async function ilCast(C, a, { hold = 560, sound = "magic4" } = {}) { const rgb = ilHue(C), f = () => ({ x: OX(a), y: OY(a) - 2 });
  stepOut(a, 46 * a.s).catch(() => {}); await wait(160); sfx(sound, .45); C.circle = clip("mc", f(), { scale: a.s * 1.25, filter: ilFox(C) ? "hue-rotate(95deg) saturate(1.5)" : "hue-rotate(40deg) saturate(1.3)", loop: true, parent: $("fground") });
  ring(f(), { rgb, r0: 20, r1: 130, ms: 520, w: 4, s: a.s }); flashActor(a, ilFox(C) ? "#ff9fd0" : "#c9a6ff", 320).catch(() => {}); await wait(hold); }
const ilUncast = async (C, a) => { if (C.circle) C.circle.stop(260); await stepBack(a); };
// a phantasm shatters: glass shards (copy) or pink embers (Fox fire), a bloom, the break sound
function ilShatter(C, P, { rgb = null, big = 1 } = {}) { const m = P.mid(), c = rgb || ilHue(C);
  if (ilFox(C)) { sfx("fire2", .4); for (let i = 0; i < 14 * big; i++) ember("hit", m.x + rnd(-30, 30), m.y + rnd(-30, 30), "255,140,200", { vy: rnd(-.2, -.06) }); }
  else shards("hit", m, IL_PALE, Math.round(16 * big), .7);   // r2: no Break sound on a phantasm shatter
  bloom(m, 90 * big, c, 380); P.fade(0, 140).then(() => P.remove()).catch(() => {}); }

// ═════════ Create Phantasm: Dread — the target suffers Weak or Shaken.
def("dread", { status: "approved", who: "keren", boss: "ill", foes: 1, name: "Create Phantasm: Dread", icon: "i_ill", tag: "Spell · new Phantasm · Weak or Shaken",
  intro: "The phantasm doesn't appear next to the caster: it rises out of the target's own shadow, behind it, and grows over it while the edges of the screen go dark. The target trembles. Then the phantasm drifts back to its place in front of the caster.",
  rules: "Magic Check vs MDEF. Hit = the chosen status (the game's own display). Miss = the phantasm still forms and drifts home; the target only shrugs.",
  tune: [TS(), TO("res", "Result", RES_ONE, 0), TO("st", "Status", ["Weak", "Shaken"], 1), T("grow", "How large it looms (%)", 150, 100, 220, 10), T("hold", "Loom hold (ms)", 620, 200, 1200, 20), T("dim", "Edge darkness (%)", 55, 0, 85, 5)],
  beats: [
    { name: "Cast", note: "circle, Magic4", run: async (C) => { C.r = bbResults(C, [ORC])[0]; await ilCast(C, WA()); } },
    { name: "From its shadow", note: "it rises behind the target", run: async (C) => { const a = WA(), t = ORC, x = OX(t) - face(t) * wid(t) * .6, y = OY(t) - 34 * t.s;
      sfx("darkness2", .35); ring({ x, y }, { rgb: "40,20,60", r0: 10, r1: 110, ms: 500, w: 10, s: t.s });
      C.P = ilMake(C, a, x, y, { under: true }); C.P.set({ sx: .4, sy: .4 }); C.P.fade(1, 420).catch(() => {}); await wait(80);
      const g = tv(C, "grow") / 100; await tween(560, EASE.outCubic, (u) => C.P.set({ sx: lerp(.4, g, u), sy: lerp(.4, g, u) })); } },
    { name: "The loom", gate: true, note: "the screen edges darken, the target trembles", run: async (C) => { const t = ORC; vignette(tv(C, "dim") / 100, 300).catch(() => {}); fdim(tv(C, "dim") / 220, 300, "#0b0414").catch(() => {});
      sfx("stare", .45); markGate();
      if (C.r.hit) { statusBeat(t); bbShiver(t, tv(C, "hold") * .8).catch(() => {}); flashActor(t, tv(C, "st") ? "#9fb6ff" : "#c9a6ff", 420).catch(() => {}); sfx(tv(C, "st") ? "darkness1" : "down1", .35); }
      else { gameNum(t, 0, { kind: "miss" }); lean(t, -6 * t.baseFlip, 160).then(() => lean(t, 0, 200)).catch(() => {}); }
      await wait(tv(C, "hold")); } },
    { name: "Home", note: "it shrinks and drifts to its place", run: async (C) => { const a = WA(), p = ilHome(C, a); vignette(0, 400).catch(() => {}); fdim(0, 400).catch(() => {}); sfx("evasion1", .3);
      tween(420, EASE.sine, (u) => C.P.set({ sx: lerp(tv(C, "grow") / 100, 1, u), sy: lerp(tv(C, "grow") / 100, 1, u) })).catch(() => {});
      await C.P.move(p.x, p.y, 520, EASE.inOut || EASE.sine, 30); await ilUncast(C, a); await wait(300); } },
  ] });

// ═════════ Create Phantasm: Mockery — next attack: an even Accuracy roll misses. Re-taunt with no MP.
def("mockery", { status: "approved", who: "keren", boss: "ill", foes: 1, name: "Create Phantasm: Mockery", icon: "i_ill", tag: "Spell · new Phantasm · taunts the foe",
  intro: "The phantasm pops up right beside the target and taunts it: three bouncy hops side to side, cute and annoying. The target turns its head to follow. The phantasm then skips home. Taunting again later skips the summon: the phantasm already on the field hops over.",
  rules: "Magic Check vs MDEF. Hit = the game's own Mockery mark. Miss = the target ignores it (no turn, no bounce at the end).",
  tune: [TS(), TO("res", "Result", RES_ONE, 0), TO("again", "Which use", ["First cast (summon)", "Taunt again (already on the field)"], 0), T("hops", "Taunt hops", 3, 1, 5, 1), T("hop", "Hop height (px)", 34, 10, 70, 2), T("gap", "Time per hop (ms)", 230, 140, 400, 10)],
  beats: [
    { name: "Cast", note: "the first cast only", run: async (C) => { C.r = bbResults(C, [ORC])[0]; const a = WA(); if (tv(C, "again")) { const h = ilHome(C, a); C.P = C.P || ilMake(C, a, h.x, h.y, { op: 1 }); sfx("magic1", .3); await wait(260); return; } await ilCast(C, a, { hold: 400, sound: "magic1" }); } },
    { name: "Pop in beside it", run: async (C) => { const a = WA(), t = ORC, x = OX(t) + face(t) * wid(t) * .85, y = OY(t) + 18 * t.s;
      if (C.P) { sfx("dash", .35); await C.P.move(x, y, 380, EASE.quad, 40); } else { C.P = ilMake(C, a, x, y); sfx("BattleCursor_2", .45); twinkles({ x, y: y - 60 }, { n: 8, r: 40, rgb: ilHue(C) }); C.P.set({ sy: .4 }); C.P.fade(1, 160).catch(() => {}); await tween(260, EASE.outBack || EASE.out, (u) => C.P.set({ sy: lerp(.4, 1, u), sx: lerp(1.3, 1, u) })); } } },
    { name: "The taunt", gate: true, note: "bouncy hops, the target follows it", run: async (C) => { const t = ORC, n = tv(C, "hops"), g = tv(C, "gap"), x0 = C.P.x, y0 = C.P.y; markGate();
      for (let i = 0; i < n; i++) { sfx(i % 2 ? "BattleCursor_2" : "BattleCursor_3", .35); const dx = (i % 2 ? -1 : 1) * 26 * t.s; C.P.move(x0 + dx, y0, g, EASE.quad, tv(C, "hop")).catch(() => {});
        tween(g * .5, EASE.out, (u) => C.P.set({ sx: lerp(1, 1.12, u), sy: lerp(1, .88, u) })).then(() => tween(g * .5, EASE.out, (u) => C.P.set({ sx: lerp(1.12, 1, u), sy: lerp(.88, 1, u) }))).catch(() => {});
        if (C.r.hit) lean(t, (i % 2 ? -8 : 8) * t.baseFlip, g * .6).catch(() => {}); await wait(g); }
      if (C.r.hit) { lean(t, 0, 160).catch(() => {}); sfx("stare", .3); flashActor(t, "#ffd36b", 300).catch(() => {}); } else gameNum(t, 0, { kind: "miss" }); await wait(260); } },
    { name: "Home", run: async (C) => { const a = WA(), p = ilHome(C, a); sfx("jump1", .25); await C.P.move(p.x, p.y, 480, EASE.quad, 40); if (C.circle) await ilUncast(C, a); await wait(260); } },
  ] });

// ═════════ Create Phantasm: Numen (generic, not Keren's Crysta) — 50 MP, essence: Ravana Physical, Asura Light, Diablos Dark.
def("numen", { status: "approved", who: "keren", boss: "ill", foes: 1, name: "Create Phantasm: Numen (class default)", icon: "i_ill", tag: "Heroic Spell · a greater Phantasm · essence pick",
  intro: "Every Illusionist without a Numen of their own gets this one; Keren keeps her approved Crysta moon. A wide circle, the field dims, and a pillar of light comes down in the essence's colour: gold for Ravana, white for Asura, violet for Diablos. A larger phantasm steps out of it with a heavy landing. No cut-in (those stay for Zero Power and crits).",
  rules: "No check. Numen's own free action at the end of the turn is its own animation (the Numen's attack), not part of this one.",
  tune: [TS(), TO("ess", "Essence", ["Ravana (Physical)", "Asura (Light)", "Diablos (Dark)"], 0), T("size", "Numen size (%)", 135, 100, 200, 5), T("dim", "Scene dim (%)", 50, 0, 85, 5), T("pillar", "Pillar time (ms)", 900, 400, 1600, 20), T("shk", "Landing shake (px)", 12, 0, 30, 1)],
  beats: [
    { name: "Wide cast", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 500, "#0a0614").catch(() => {}); await ilCast(C, a, { hold: 700 }); sfx("magic3", .35); ring(feet(a), { rgb: ilHue(C), r0: 40, r1: 260, ms: 700, w: 5, s: a.s }); await wait(300); } },
    { name: "The pillar", note: "the essence's colour", run: async (C) => { const a = WA(), e = tv(C, "ess"), p = ilSpot(a, 0), rgb = ["255,206,110", "255,250,235", "176,110,255"][e];
      C.rgb = rgb; C.spot = p; sfx(e === 2 ? "darkness3" : "saint4", .5); sfx("magic4", .3);
      C.pil = clip("117_light_pillar_1", { x: p.x, y: p.y }, { scale: a.s * 1.4, filter: ["sepia(1) saturate(3) hue-rotate(-10deg) brightness(1.2)", "brightness(1.4)", "hue-rotate(200deg) saturate(2)"][e] });
      addP("hit", { x: p.x, y: p.y, life: tv(C, "pillar"), draw: (c, q, u) => { const k = Math.sin(u * Math.PI); c.fillStyle = `rgba(${rgb},${.35 * k})`; c.fillRect(q.x - 46 * a.s * k, 0, 92 * a.s * k, q.y); glow(c, q.x, q.y - 20, 140 * a.s * k, rgb, .6 * k); } });
      shake(3, tv(C, "pillar")).catch(() => {}); await wait(tv(C, "pillar") * .55); } },
    { name: "It steps out", gate: true, note: "a heavy landing", run: async (C) => { const a = WA(), p = C.spot, s = tv(C, "size") / 100; C.P = ilMake(C, a, p.x, p.y - 160 * a.s, { s }); C.P.fade(1, 200).catch(() => {});
      await C.P.move(p.x, p.y, 240, EASE.in); markGate(); sfx("explosion1", .35); sfx("SE_JUMPLANDA", .45); flash(`rgb(${C.rgb})`, .35, 20, 260).catch(() => {}); shake(tv(C, "shk"), 360).catch(() => {});
      dustBurst({ x: p.x, y: p.y }, { n: 14, s: a.s * 1.2 }); ring({ x: p.x, y: p.y }, { rgb: C.rgb, r0: 30, r1: 220, ms: 520, w: 6, s: a.s });
      tween(160, EASE.out, (u) => C.P.set({ sy: lerp(.86, 1, u), sx: lerp(1.12, 1, u) })).catch(() => {}); twinkles(C.P.mid(), { n: 10, r: 70, rgb: C.rgb }); await wait(700); } },
    { name: "Settle", run: async (C) => { fdim(0, 500).catch(() => {}); await ilUncast(C, WA()); await wait(300); } },
  ] });

// ═════════ Mirage Blitz — every phantasm charges ONE enemy, one shared check, HR + 10 each, Dazed, ignores Resistances.
def("blitz", { status: "approved", who: "keren", boss: "ill", foes: 1, name: "Mirage Blitz", icon: "i_ill", tag: "Spell · all Phantasms charge one foe · Dazed",
  intro: "Every phantasm on the field charges the same enemy from a different angle, one right after another, leaving afterimages. Each one shatters on contact. The last impact sets off one combined burst and the Dazed stars.",
  rules: "One Magic Check for all. The game shows one number per phantasm (HR + 10 each) or one total, whichever the card does; here one number per impact. Miss = they all pass through it and fade.",
  tune: [TS(), TO("res", "Result", RES_ONE, 0), T("n", "Phantasms on the field", 3, 1, 3, 1), T("gap", "Time between charges (ms)", 150, 60, 320, 10), T("travel", "Charge time (ms)", 300, 160, 520, 10), T("shk", "Last-impact shake (px)", 14, 0, 30, 1), T("dmg", "Damage per phantasm, example", 18, 8, 40, 1)],
  beats: [
    { name: "Cast", note: "they all flare", run: async (C) => { const a = WA(); C.r = bbResults(C, [ORC])[0]; await ilCast(C, a, { hold: 420 }); for (const P of C.PH || []) { bloom(P.mid(), 70, ilHue(C), 360); } sfx("magic3", .35); await wait(260); } },
    { name: "The blitz", gate: true, note: "one by one from different angles", run: async (C) => { const t = ORC, L = C.PH || [], c = center(t), ang = [[-.9, -.4], [-.6, .35], [-1, .05]];
      for (let i = 0; i < L.length; i++) { const P = L[i], last = i === L.length - 1, side = ang[i % 3], st = { x: OX(t) + face(t) * (130 + 40 * i) * t.s, y: OY(t) + [-90, 80, -10][i % 3] * t.s * .7 };
        sfx("evasion1", .35); P.move(st.x, st.y, 120, EASE.out).catch(() => {}); await wait(120);
        for (let k = 0; k < 3; k++) wait(k * 50).then(() => { const g = ilMake(C, WA(), P.x, P.y, { op: .3 }); g.fade(0, 260).then(() => g.remove()).catch(() => {}); }).catch(() => {});
        await P.move(OX(t), OY(t), tv(C, "travel"), EASE.in); if (i === 0) markGate();
        ilShatter(C, P, { big: last ? 1.4 : .9 });
        if (C.r.hit) { clip("001_hit_physical", c, { scale: t.s, z: 4000 }); sfx("blowS", .4); gameNum(t, tv(C, "dmg"), { crit: C.r.crit && last }); hitReact(t, last ? "strong" : "normal"); }
        else if (last) { gameNum(t, 0, { kind: "miss" }); }
        if (!last) await wait(tv(C, "gap")); }
      if (C.r.hit) { sfx("explosion1", .35); flash(ilFox(C) ? "#ffb3d9" : "#d9c4ff", .4, 20, 260).catch(() => {}); impactRays(c, 14, 14, 240 * t.s, 320, ilHue(C)); shake(tv(C, "shk"), 320).catch(() => {}); await hitstop(110);
        await wait(160); sfx("Paralyze1", .3); statusBeat(t); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); }
      C.PH = []; await wait(700); } },
    { name: "Back", run: async (C) => { await ilUncast(C, WA()); await wait(250); } },
  ] });

// ═════════ Spectral Light — every phantasm shatters in a blinding light: Dazed or Shaken on each target hit (up to three).
def("spectral", { status: "approved", who: "keren", boss: "ill", foes: 3, name: "Spectral Light", icon: "i_ill", tag: "Spell · Phantasms burst into light · Dazed or Shaken",
  intro: "The phantasms don't move. They flare white where they stand, shake, and break all at once into a blinding flash. Thin rays cut from the burst to every target. Dazed = yellow stars over the head; Shaken = a cold blue shudder.",
  rules: "One Magic Check per target. Hit = the chosen status (the game's own display); a miss shows MISS on that target only.",
  tune: [TS(), TO("res", "Result", RES_MULTI, 0), TO("st", "Status", ["Dazed", "Shaken"], 0), T("n", "Phantasms on the field", 3, 1, 3, 1), T("charge", "Flare time (ms)", 620, 300, 1200, 20), T("flash", "Flash strength (%)", 70, 20, 100, 5)],
  beats: [
    { name: "Cast", run: async (C) => { C.L = ilFoes(); C.R = bbResults(C, C.L, true); await ilCast(C, WA(), { hold: 380 }); } },
    { name: "They flare", note: "white, trembling", run: async (C) => { const L = C.PH || [], ms = tv(C, "charge"); sfx("magic4", .35); sfx("Starlight", .35);
      for (const P of L) { const m = P.mid(); addP("hit", { x: m.x, y: m.y, life: ms, draw: (c, p, u) => glow(c, p.x + rnd(-3, 3), p.y, 40 + 90 * u, IL_WHITE, .25 + .6 * u) });
        tween(ms, EASE.lin, (u) => P.set({ ox: Math.sin(u * 60) * 4 * u })).catch(() => {}); }
      await wait(ms); } },
    { name: "Blinding light", gate: true, note: "one flash, rays to every target", run: async (C) => { const L = C.PH || []; markGate(); sfx("Flash1", .5); sfx("Saint3", .3);
      flash("#fffdf2", tv(C, "flash") / 100, 30, 380).catch(() => {}); for (const P of L) ilShatter(C, P, { rgb: IL_WHITE, big: 1.1 });
      const src = L.length ? L[0].mid() : center(WA());
      C.L.forEach((t, i) => { const q = center(t); addP("hit", { x: src.x, y: src.y, life: 360, draw: (c, p, u) => { c.strokeStyle = `rgba(${IL_WHITE},${1 - u})`; c.lineWidth = 6 * (1 - u) + 1; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(lerp(p.x, q.x, Math.min(1, u * 3)), lerp(p.y, q.y, Math.min(1, u * 3))); c.stroke(); } });
        wait(120 + i * 60).then(() => { if (!C.R[i].hit) { gameNum(t, 0, { kind: "miss" }); return; } statusBeat(t);
          if (tv(C, "st") === 0) { sfx("Paralyze1", .25); for (let s = 0; s < 3; s++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + s * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); }
          else { sfx("down1", .25); bbShiver(t, 520).catch(() => {}); flashActor(t, "#8fb4ff", 420).catch(() => {}); } }).catch(() => {}); });
      C.PH = []; await wait(1000); } },
    { name: "Back", run: async (C) => { await ilUncast(C, WA()); await wait(250); } },
  ] });

// ═════════ Vital Sacrifice (20 HP) + Essence Sacrifice (20 MP) — each phantasm runs to an ally and shatters into a cloud.
function ilSacrifice(key, name, mp) {
  def(key, { status: "approved", who: "keren", boss: "ill", side: "ally", foes: 3, name, icon: "i_ill", tag: "Spell · Phantasms run to allies · " + (mp ? "20 MP" : "20 HP") + " each",
    intro: "Each phantasm runs to one ally and breaks over them " + (mp ? "in a spray of blue mana" : "in a soft green cloud of healing") + ". Vital Sacrifice and Essence Sacrifice are the same animation; only the colour changes.",
    rules: "No check. One phantasm per ally. The " + (mp ? "MP" : "HP") + " number is the game's own.",
    tune: [TS(), T("n", "Phantasms on the field", 3, 1, 3, 1), T("run", "Run time (ms)", 420, 200, 800, 10), T("gap", "Time between allies (ms)", 140, 40, 400, 10), T("amt", "Amount, example", 20, 10, 40, 1)],
    beats: [
      { name: "Cast", run: async (C) => { await ilCast(C, WA(), { hold: 380 }); } },
      { name: "To the allies", gate: true, note: mp ? "blue mana spray" : "green healing cloud", run: async (C) => { const L = C.PH || [], A = ilAllies(L.length); let first = true;
        for (let i = 0; i < L.length; i++) { const P = L[i], t = A[i]; if (!t) break; sfx("dash", .3); await P.move(OX(t) + face(t) * wid(t) * .3, OY(t) + 6, tv(C, "run"), EASE.quad, 26);
          if (first) { markGate(); first = false; } ilShatter(C, P, { rgb: mp ? IL_MANA : IL_HEAL, big: .8 });
          if (mp) { sfx("Recovery", .4); toss("hit", center(t), (c) => glow(c, 0, 0, 7, IL_MANA, .9), { n: 14, up: .4 }); clip("041_heal_one_1", feet(t), { scale: t.s, filter: "hue-rotate(95deg) saturate(1.4)" }); gameNum(t, tv(C, "amt"), { kind: "gain", resource: "mp" }); }
          else { sfx("Heal3", .4); clip("041_heal_one_1", feet(t), { scale: t.s }); gameNum(t, tv(C, "amt"), { kind: "gain" }); }
          flashActor(t, mp ? "#9fd2ff" : "#b6ffc4", 360).catch(() => {}); await wait(tv(C, "gap")); }
        C.PH = []; await wait(900); } },
      { name: "Back", run: async (C) => { await ilUncast(C, WA()); await wait(250); } },
    ] }); }
// allies come from the host's target list (the page's roles give Hina, Zarg, Blanche for side "ally" moves)
const ilAllies = (n) => { if (IL_NT != null) return TARGETS.slice(0, Math.min(n, IL_NT)); const out = []; for (let i = 0; i < n; i++) { const t = moveTarget(i); if (t && !out.includes(t)) out.push(t); } return out; };
ilSacrifice("vital", "Vital Sacrifice", false);
ilSacrifice("essence", "Essence Sacrifice", true);

// ═════════ Phantasmal Recovery — shatter one phantasm to recover SL × 5 HP (does not set off Phantasmal Echo).
def("precover", { status: "approved", changes: [{"id":"r2-break","re":"Remove Break from most phantasm family action","text":"Removed Break from the phantasm shatter itself, so it is gone from every new phantasm move: Phantasmal Recovery, Mirage Blitz, Spectral Light, Vital and Essence Sacrifice. Fox fire's Fire2 stays. The already-approved game animations (Multi Shatter, Illusory Shield, Strike, Detonate) were not touched; say if you want Break out of those too."}], who: "keren", boss: "ill", foes: 1, name: "Phantasmal Recovery", icon: "i_ill", tag: "Active · shatter one Phantasm · HP to yourself",
  intro: "No circle: just a beckoning hand. One phantasm drifts back into the caster and breaks against her; its green shards turn and flow into her body.",
  rules: "No check. The HP number is the game's own. Phantasmal Echo does not fire, so there is no echo cue here.",
  tune: [TS(), T("drift", "Drift time (ms)", 520, 250, 900, 10), T("hp", "HP, example", 15, 5, 25, 1)],
  beats: [
    { name: "Beckon", run: async (C) => { const a = WA(); C.PH = (C.PH || []).slice(0, 1); sfx("magic1", .3); lean(a, 8 * a.baseFlip, 220).catch(() => {}); flashActor(a, "#c9a6ff", 260).catch(() => {}); await wait(300); } },
    { name: "Into her", gate: true, note: "it breaks, the shards flow in", run: async (C) => { const a = WA(), P = C.PH[0]; if (!P) return; await P.move(OX(a) + face(a) * wid(a) * .25, OY(a), tv(C, "drift"), EASE.in);
      markGate(); ilShatter(C, P, { rgb: IL_HEAL, big: .9 }); const m = center(a);
      for (let i = 0; i < 10; i++) { const s = { x: m.x + rnd(-80, 80), y: m.y + rnd(-70, 50) }; fly(s, m, { ms: rnd(320, 520), ease: EASE.in, arc: 30, draw: (c) => glow(c, 0, 0, 9, IL_HEAL, .9) }).catch(() => {}); }
      await wait(420); sfx("Heal3", .4); clip("041_heal_one_1", feet(a), { scale: a.s }); flashActor(a, "#b6ffc4", 360).catch(() => {}); gameNum(a, tv(C, "hp"), { kind: "gain" }); lean(a, 0, 200).catch(() => {}); C.PH = []; await wait(900); } },
  ] });

// ═════════ Placebo Energy — up to three creatures: +40 max and current HP for 3 turns (Lv.20 50, Lv.40 60). An illusion.
def("placebo", { status: "approved", who: "keren", boss: "ill", side: "ally", foes: 3, name: "Placebo Energy", icon: "i_ill", tag: "Spell · up to three · +40 max HP for 3 turns",
  intro: "No phantasm is spent. A prism shimmer settles over each ally like a thin veil; their bodies glow healthy green and grow a little stronger. The colour wobbles for a moment as it settles: it isn't quite real.",
  rules: "No check. The extra HP and its 3-turn timer are the game's own display. The HP bar grows in the game; a number stands in here.",
  tune: [TS(), T("gap", "Time between allies (ms)", 160, 40, 400, 10), T("wobble", "Colour wobble (ms)", 520, 0, 1200, 20), T("hp", "Extra HP, example", 40, 40, 60, 10)],
  beats: [
    { name: "Cast", run: async (C) => { await ilCast(C, WA(), { hold: 480, sound: "magic1" }); } },
    { name: "The veil", gate: true, note: "a prism shimmer over each ally", run: async (C) => { const A = ilAllies(3); let first = true;
      for (const t of A) { const c = center(t), h = hgt(t); sfx("Saint2", .3);
        addP("hit", { x: c.x, y: c.y, life: 1200, draw: (cx, p, u) => { const k = Math.sin(Math.min(1, u * 1.4) * Math.PI); for (let i = 0; i < 5; i++) { const hue = (i * 72 + u * 360) % 360; cx.strokeStyle = `hsla(${hue},90%,75%,${.5 * k})`; cx.lineWidth = 3;
          cx.beginPath(); cx.ellipse(p.x, p.y + h * .2 - u * h * .5 + i * 8, wid(t) * .55, 12, 0, 0, Math.PI * 2); cx.stroke(); } } });
        if (first) { markGate(); first = false; } clip("052_powerup_2", feet(t), { scale: t.s * .9, filter: "hue-rotate(-40deg) saturate(1.2)" });
        flashActor(t, "#b6ffc4", 400).catch(() => {}); gameNum(t, tv(C, "hp"), { kind: "gain" });
        if (tv(C, "wobble")) tween(tv(C, "wobble"), EASE.lin, (u) => { t.media.style.filter = `hue-rotate(${Math.sin(u * 18) * 40 * (1 - u)}deg)`; }).then(() => { t.media.style.filter = ""; }).catch(() => {});
        await wait(tv(C, "gap")); }
      sfx("Up1", .35); await wait(1000); } },
    { name: "Back", run: async (C) => { await ilUncast(C, WA()); await wait(250); } },
  ] });

// ═════════ ORATOR — speech = sound-wave rings, never words.
// rings of speech from the caster's mouth to a target point
function orWaves(a, to, { n = 3, rgb = OR_RED, gap = 130, ms = 420, w = 5 } = {}) { const m0 = { x: OX(a) + face(a) * wid(a) * .22, y: OY(a) - hgt(a) * .78 }, dx = to.x - m0.x, dy = to.y - m0.y, ang = Math.atan2(dy, dx);
  for (let i = 0; i < n; i++) addP("hit", { x: m0.x, y: m0.y, life: ms + i * gap, draw: (c, p, u0) => { const L = ms + i * gap, u = Math.max(0, (u0 * L - i * gap) / ms); if (u <= 0) return;
    const x = p.x + dx * EASE.out(u), y = p.y + dy * EASE.out(u), r = 16 + 40 * u; c.strokeStyle = `rgba(${rgb},${.9 * (1 - u * .7)})`; c.lineWidth = w * (1 - u * .5);
    c.beginPath(); c.arc(x, y, r, ang - .9, ang + .9); c.stroke(); } }); }

// ═════════ Condemn — 5 MP, opposed INS+WLP: the target loses SL × 10 MP and is Dazed or Shaken.
def("condemn", { status: "approved", who: "blanche", boss: "ora", foes: 1, name: "Condemn", icon: "i_ora", tag: "Active · 5 MP · opposed check · MP loss, Dazed or Shaken",
  intro: "The orator steps forward and points. Three hard red sound-rings hit the target and the camera punches in on it. The target staggers, blue MP shards break off it, then the chosen status lands: yellow stars for Dazed, a cold shudder for Shaken.",
  rules: "Opposed INS + WLP. Lost = the rings break apart in the air and the target shrugs. The MP loss number and the status are the game's own.",
  tune: [TO("res", "Opposed check", ["Won", "Lost"], 0), TO("st", "Status", ["Dazed", "Shaken"], 1), T("rings", "Sound rings", 3, 1, 5, 1), T("punch", "Camera punch-in (%)", 12, 0, 30, 1), T("shk", "Shake (px)", 8, 0, 24, 1), T("mp", "MP lost, example", 20, 10, 50, 10)],
  beats: [
    { name: "The accusation", note: "a step forward, a pointing arm", run: async (C) => { const a = WA(); C.won = moveCheck(ORC, () => ({ hit: tv(C, "res") === 0 })).hit;
      sfx("SE_footstamp2", .45); await stepOut(a, 40 * a.s); await lean(a, 12 * a.baseFlip, 120); flashActor(a, "#ff9a8a", 200).catch(() => {}); } },
    { name: "Condemned", gate: true, note: "red rings, a camera punch, MP shards", run: async (C) => { const a = WA(), t = ORC, c = center(t); sfx("Bell1", .45); orWaves(a, c, { n: tv(C, "rings") });
      await wait(380); markGate();
      if (!C.won) { sfx("Miss", .35); shards("hit", { x: lerp(OX(a), c.x, .7), y: c.y }, "255,170,160", 10, .4); gameNum(t, 0, { kind: "miss" }); await wait(500); return; }
      sfx("SE_BTL_HitBlowM", .4); flash("#ff4a3a", .25, 20, 200).catch(() => {}); shake(tv(C, "shk"), 260).catch(() => {});
      if (tv(C, "punch")) FCAM.to({ x: c.x, y: c.y, z: 1 + tv(C, "punch") / 100, r: 0 }, 140, EASE.out).catch(() => {});
      hitReact(t, "strong"); slide(t, -face(t) * 18 * t.s, 120, t.dy).then(() => slide(t, 0, 220, t.dy)).catch(() => {});
      for (let i = 0; i < 10; i++) { const an = rnd(-2.6, -.5); fly(c, { x: c.x + Math.cos(an) * 90, y: c.y + Math.sin(an) * 90 }, { ms: 420, ease: EASE.out, draw: (cx) => { cx.fillStyle = `rgba(${IL_MANA},.9)`; cx.fillRect(-4, -4, 8, 8); } }).catch(() => {}); }
      gameNum(t, tv(C, "mp"), { resource: "mp" }); await wait(420);
      statusBeat(t); if (tv(C, "st") === 0) { sfx("Paralyze1", .3); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); }
      else { sfx("down1", .3); bbShiver(t, 520).catch(() => {}); flashActor(t, "#8fb4ff", 420).catch(() => {}); }
      await wait(600); if (tv(C, "punch")) await camHome(260); } },
    { name: "Back", run: async () => { const a = WA(); lean(a, 0, 160).catch(() => {}); await stepBack(a); await wait(250); } },
  ] });

// ═════════ Encourage — 5 MP: another creature recovers SL × 5 HP and raises one Attribute one die size.
def("encourage", { status: "approved", who: "blanche", boss: "ora", side: "ally", foes: 2, name: "Encourage", icon: "i_ora", tag: "Active · 5 MP · ally heals + one Attribute up",
  intro: "The orator turns to the ally and calls out: warm gold sound-rings carry over. The ally does a small bouncy hop, heal sparkles rise, and a glow in the chosen Attribute's colour wraps them: Dexterity green, Insight blue, Might red, Willpower violet.",
  rules: "No check. The HP number and the Attribute raise (until the start of your next turn) are the game's own display.",
  tune: [TO("attr", "Attribute", ["Dexterity", "Insight", "Might", "Willpower"], 2), T("rings", "Sound rings", 3, 1, 5, 1), T("hop", "Ally hop (px)", 22, 0, 50, 2), T("hp", "HP, example", 15, 5, 25, 5)],
  beats: [
    { name: "A call", note: "warm gold rings to the ally", run: async (C) => { const a = WA(), t = moveTarget(0); sfx("Up2", .35); await lean(a, -8 * a.baseFlip, 140); orWaves(a, center(t), { n: tv(C, "rings"), rgb: OR_GOLD, ms: 520, w: 4 }); await wait(560); } },
    { name: "Encouraged", gate: true, note: "a bouncy hop, heal, the Attribute glow", run: async (C) => { const a = WA(), t = moveTarget(0), rgb = ["110,230,120", "90,175,255", "255,90,80", "176,110,255"][tv(C, "attr")]; markGate();
      sfx("Success_1", .4); squash(t, 1.1, .86, 90).then(() => squash(t, .92, 1.1, 110)).then(() => squash(t, 1, 1, 140)).catch(() => {}); liftTo(t, tv(C, "hop") * t.s, 140).then(() => liftTo(t, 0, 180, EASE.in)).catch(() => {});
      clip("041_heal_one_1", feet(t), { scale: t.s }); gameNum(t, tv(C, "hp"), { kind: "gain" }); await wait(320);
      sfx("Powerup", .3); ring(feet(t), { rgb, r0: 20, r1: 110, ms: 520, w: 5, s: t.s }); flashActor(t, `rgb(${rgb})`, 420).catch(() => {}); for (let i = 0; i < 8; i++) ember("hit", OX(t) + rnd(-30, 30), OY(t) - rnd(10, hgt(t) * .8), rgb, { vy: rnd(-.12, -.05) });
      lean(a, 0, 160).catch(() => {}); await wait(800); } },
  ] });

// ═════════ Unexpected Ally — 1 Fabula Point: a non-hostile creature becomes helpful.
def("ally", { status: "approved", changes: [{"id":"r2-flower","re":"remove Flower sfx","text":"Removed. The landing now plays only Saint1 with the glint."}], who: "blanche", boss: "ora", foes: 1, name: "Unexpected Ally", icon: "i_ora", tag: "Active · 1 Fabula Point · a creature turns helpful",
  intro: "A gold Fabula Point coin flips up from the orator's hand and arcs to the creature. When it lands, the creature's wary red edge softens to white, a small glint, a friendly chime.",
  rules: "No check (the GM confirms the target). The creature's new attitude is the game's own; nothing changes sides on the board.",
  tune: [T("arc", "Coin arc (px)", 140, 60, 260, 10), T("fly", "Coin flight (ms)", 620, 300, 1000, 20)],
  beats: [
    { name: "The coin", note: "a gold Fabula Point flips over", run: async (C) => { const a = WA(), t = ORC; sfx("Coin", .45); flashActor(a, "#ffe4a0", 220).catch(() => {});
      flashActor(t, "#ff6a5a", 500).catch(() => {});
      await fly(hand(a), { x: OX(t), y: OY(t) - hgt(t) * 1.05 }, { ms: tv(C, "fly"), arc: tv(C, "arc"), spin: 14, draw: (c) => { glow(c, 0, 0, 22, OR_GOLD, .6); c.fillStyle = "#ffd36b"; c.beginPath(); c.ellipse(0, 0, 10, 10 * Math.abs(Math.cos(performance.now() / 60)), 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = "#a46b10"; c.lineWidth = 2; c.stroke(); } }); } },
    { name: "Helpful", gate: true, note: "red softens to white, a glint", run: async (C) => { const t = ORC; markGate(); sfx("Saint1", .25); twinkles({ x: OX(t), y: OY(t) - hgt(t) * .9 }, { n: 10, r: 40, rgb: OR_GOLD });
      flashActor(t, "#ffffff", 700).catch(() => {}); ring(feet(t), { rgb: OR_WARM, r0: 20, r1: 120, ms: 600, w: 4, s: t.s }); squash(t, 1.05, .95, 120).then(() => squash(t, 1, 1, 160)).catch(() => {}); await wait(1000); } },
  ] });

// ═════════ TINKERER — every branch of Gadgets. Machinist mood: tracers, orange blasts, cyan holo, green gas, smoke that hangs.
function tkSmoke(pt, { n = 6, s = 1, rgb = TK_SMOKE } = {}) { for (let i = 0; i < n; i++) addP("hit", { x: pt.x + rnd(-14, 14) * s, y: pt.y + rnd(-10, 10) * s, vx: rnd(-.03, .03), vy: rnd(-.05, -.015), life: rnd(900, 1500), r: rnd(14, 26) * s,
  draw: (c, p, u) => { c.fillStyle = `rgba(${rgb},${.38 * (1 - u)})`; c.beginPath(); c.arc(p.x, p.y, p.r * (1 + u * 1.2), 0, Math.PI * 2); c.fill(); } }); }
function tkGear(pt, { rgb = TK_CYAN, ms = 420, r = 26 } = {}) { addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => { const k = Math.sin(u * Math.PI); c.save(); c.translate(p.x, p.y); c.rotate(u * 4); c.strokeStyle = `rgba(${rgb},${k})`; c.lineWidth = 3;
  c.beginPath(); c.arc(0, 0, r * .6, 0, Math.PI * 2); c.stroke(); for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4; c.beginPath(); c.moveTo(Math.cos(an) * r * .6, Math.sin(an) * r * .6); c.lineTo(Math.cos(an) * r, Math.sin(an) * r); c.stroke(); } c.restore(); glow(c, p.x, p.y, r * 1.4, rgb, .35 * k); } }); }
// a vial: pale cap over coloured liquid (the approved Gadgets vial)
const tkVial = (rgb) => (c, p) => { c.shadowColor = `rgb(${rgb})`; c.shadowBlur = 10; c.fillStyle = "#cfe7f5"; c.fillRect(-6, -13, 12, 6); c.fillStyle = `rgb(${rgb})`; c.beginPath(); c.roundRect ? c.roundRect(-8, -8, 16, 22, [3, 3, 7, 7]) : c.rect(-8, -8, 16, 22); c.fill(); c.shadowBlur = 0; };
const TK_EFF = [["Poison (damage)", "150,220,90", "poison"], ["Healing (HP)", "110,230,140", "heal"], ["Fire", "255,140,60", "fire"], ["Ice", "140,210,255", "ice"], ["Bolt", "255,230,90", "bolt"], ["Air", "150,240,190", "air"], ["Earth", "200,150,90", "earth"], ["Dark", "160,90,230", "dark"], ["A status / attribute boost", "255,206,110", "buff"]];
const TK_TGT = ["You or one ally", "One enemy", "You and every ally", "Every enemy"];

// ═════════ Alchemy (Basic 3 IP · Advanced 4 IP · Superior 5 IP): roll 2/3/4 d20, assign target + effect, the potion hits.
def("alchemy", { status: "approved", who: "zarg", boss: "tin", foes: 3, name: "Alchemy (Basic · Advanced · Superior)", icon: "i_tin", tag: "Gadgets · Inventory action · a potion by the dice",
  intro: "Builds on the approved Gadgets vial toss. Zarg juggles one vial per die (2, 3 or 4), pours them into a flask with a gear-glint (Reassemble), and the mix takes the effect's colour. One target: an arc toss and a burst. A whole side: the flask goes up high and bursts into a rain over them. Superior adds a heat-vent puff of steam.",
  rules: "The dice and the two picks are the game's own menu (before this plays). Numbers and statuses are the game's own. Potion Rain on a mix is not modelled.",
  tune: [TO("tier", "Tier", ["Basic (2 dice)", "Advanced (3 dice)", "Superior (4 dice)"], 0), TO("tgt", "Target die", TK_TGT, 1), TO("eff", "Effect die", TK_EFF.map((e) => e[0]), 2), T("juggle", "Juggle time (ms)", 620, 300, 1200, 20), T("arc", "Throw height (px)", 170, 80, 300, 10), T("amt", "Amount, example", 30, 10, 60, 5)],
  beats: [
    { name: "Juggle", note: "one vial per die", run: async (C) => { const a = WA(), n = tv(C, "tier") + 2, h = hand(a), ms = tv(C, "juggle"), cols = [TK_TEAL, "255,140,60", "150,220,90", "176,110,255"];
      stepOut(a, 40 * a.s).catch(() => {}); sfx("Item1", .35); await wait(120);
      for (let i = 0; i < n; i++) addP("hit", { x: h.x, y: h.y, life: ms, draw: (c, p, u) => { const ph = u * Math.PI * 2 * 1.5 + i * Math.PI * 2 / n, x = p.x + Math.cos(ph) * 26 * a.s, y = p.y - 40 * a.s - Math.abs(Math.sin(ph)) * 60 * a.s;
        c.save(); c.translate(x, y); c.rotate(ph * 2); tkVial(cols[i % 4])(c); c.restore(); } });
      for (let i = 0; i < 3; i++) wait(i * ms / 3).then(() => sfx("SE_SWINGA", .2)).catch(() => {}); await wait(ms); } },
    { name: "Mix", note: "into one flask, a gear glint", run: async (C) => { const a = WA(), h = hand(a), e = TK_EFF[tv(C, "eff")]; sfx("Liquid", .4); sfx("Switch1", .3); tkGear({ x: h.x, y: h.y - 30 }, { rgb: e[1] });
      addP("hit", { x: h.x, y: h.y - 26, life: 420, draw: (c, p, u) => { c.save(); c.translate(p.x, p.y); c.scale(1.3, 1.3); tkVial(e[1])(c); c.restore(); glow(c, p.x, p.y, 30, e[1], .5 * Math.sin(u * Math.PI)); } });
      if (tv(C, "tier") === 2) { sfx("Wind4", .35); tkSmoke({ x: OX(a) - face(a) * wid(a) * .3, y: OY(a) - hgt(a) * .6 }, { n: 8, s: a.s, rgb: "235,235,240" }); }
      await wait(420); } },
    { name: "The potion", gate: true, note: "a toss or a rain", run: async (C) => { const a = WA(), e = TK_EFF[tv(C, "eff")], g = tv(C, "tgt"), single = g < 2;
      const P2 = (typeof PARTY !== "undefined" ? PARTY : []).filter((p) => p !== a), L = IL_NT != null ? [...(C.self ? [a] : []), ...TARGETS.slice(0, IL_NT)] : g === 0 ? [P2[0] || a] : g === 1 ? [ORC] : g === 2 ? [a, ...P2] : foeList(); const heal = e[2] === "heal" || e[2] === "buff";
      sfx("SE_SWINGA", .35);
      if (single) { const t = L[0]; await fly({ x: hand(a).x, y: hand(a).y - 26 }, center(t), { ms: 620, arc: tv(C, "arc"), spin: 12, draw: tkVial(e[1]) }); }
      else { const mid = L.reduce((s, t) => ({ x: s.x + OX(t) / L.length, y: s.y + OY(t) / L.length }), { x: 0, y: 0 }), top = { x: mid.x, y: mid.y - 380 };
        await fly({ x: hand(a).x, y: hand(a).y - 26 }, top, { ms: 520, ease: EASE.out, spin: 10, draw: tkVial(e[1]) }); sfx("Break", .4); bloom(top, 80, e[1], 300);
        for (const t of L) for (let i = 0; i < 6; i++) { const q = { x: OX(t) + rnd(-30, 30), y: OY(t) - hgt(t) * .7 + rnd(-20, 20) }; fly(top, q, { ms: rnd(320, 460), ease: EASE.in, draw: (c) => glow(c, 0, 0, 6, e[1], .9) }).catch(() => {}); }
        await wait(400); }
      markGate(); sfx("Break", .4);
      for (const t of L) { clip("gg_burst_anim02", center(t), { scale: t.s * .5, blend: "screen", filter: `drop-shadow(0 0 6px rgb(${e[1]}))` }); bloom(center(t), 70, e[1], 340);
        if (heal) { sfx(e[2] === "heal" ? "Heal3" : "Up1", .3); clip(e[2] === "heal" ? "041_heal_one_1" : "052_powerup_2", feet(t), { scale: t.s }); if (e[2] === "heal") gameNum(t, tv(C, "amt"), { kind: "gain" }); }
        else { sfx(e[2] === "poison" ? "Poison" : e[2] === "fire" ? "Fire1" : e[2] === "ice" ? "Ice1" : e[2] === "bolt" ? "Thunder3" : e[2] === "air" ? "Wind4" : e[2] === "earth" ? "Earth2" : "Darkness1", .3); gameNum(t, tv(C, "amt"), { element: e[2] }); hitReact(t, "normal"); if (e[2] === "poison") tkSmoke(center(t), { n: 6, s: t.s, rgb: "120,200,80" }); } }
      await wait(900); } },
    { name: "Back", run: async () => { await stepBack(WA()); await wait(250); } },
  ] });

// ═════════ Infusion (Basic · Advanced · Superior) — after a hit, 2 IP: +5 damage, the damage changes type (or Vampire / Venom).
const TK_INF = [["Cryo (ice)", "140,210,255", "ice", "Ice2"], ["Pyro (fire)", "255,140,60", "fire", "Fire1"], ["Volt (bolt)", "255,230,90", "bolt", "Thunder3"], ["Cyclone (air)", "150,240,190", "air", "Wind4"], ["Exorcism (light)", "255,250,220", "light", "Saint3"], ["Seismic (earth)", "200,150,90", "earth", "Earth2"], ["Shadow (dark)", "160,90,230", "dark", "Darkness1"], ["Venom (poison)", "150,220,90", "poison", "Poison"], ["Vampire (drain)", "230,40,70", "physical", "Absorb1"]];
def("infusion", { status: "approved", who: "zarg", boss: "tin", foes: 1, name: "Infusion (Basic · Advanced · Superior)", icon: "i_tin", tag: "Gadgets · on a hit · +5, the damage changes type",
  intro: "Plays on top of the attack's own hit. As the shot is fired, a cartridge snaps into the weapon with a flash of the infusion's colour; on the hit, a burst of that element lands with the +5 number. Venom leaves a green gas with a violet core (Bioblaster); Vampire pulls red streams back to Zarg.",
  rules: "The attack before it is a stand-in (the weapon's own animation in the game). The extra burst rides the attack's hit; if the game can't layer it there, it plays right after the attack instead.",
  tune: [TO("inf", "Infusion", TK_INF.map((e) => e[0]), 1), TW_R(), T("load", "Cartridge snap (ms)", 260, 120, 500, 10), T("size", "Element burst size (%)", 100, 50, 180, 10), T("dmg", "Damage with the +5, example", 23, 10, 50, 1)],
  beats: [
    { name: "Load", note: "a cartridge snaps in", run: async (C) => { const a = WA(), e = TK_INF[tv(C, "inf")], h = hand(a); sfx("Load", .45); sfx("Switch2", .3); tkGear(h, { rgb: e[1], ms: tv(C, "load") + 120, r: 20 });
      addP("hit", { x: h.x, y: h.y, life: tv(C, "load"), draw: (c, p, u) => { c.fillStyle = `rgba(${e[1]},${1 - u})`; c.fillRect(p.x - 5, p.y - 30 * (1 - u) - 10, 10, 18); } }); flashActor(a, `rgb(${e[1]})`, 260).catch(() => {}); await wait(tv(C, "load")); } },
    { name: "The shot (stand-in)", note: "the weapon's own attack", run: async (C) => { const a = WA(), t = ORC, w = bbRanged(C); sfx(w.shot, .45); muzzle(a, .7); tracer(hand(a), center(t), TK_TRACE, 160); await wait(140); } },
    { name: "Infused hit", gate: true, note: "the element lands with the +5", run: async (C) => { const a = WA(), t = ORC, e = TK_INF[tv(C, "inf")], c = center(t), s = tv(C, "size") / 100; markGate();
      clip(bbRanged(C).clip, c, { scale: t.s * .9, z: 4000 }); sfx(e[3], .4); hitReact(t, "normal"); gameNum(t, tv(C, "dmg"), { element: e[2] });
      const px = { ice: "ice_nova", fire: "fire_pillar", bolt: "bolt_static_burst", air: "air_tornado", light: "light_smite", earth: "dg_dirt", dark: "dark_burst", poison: "nox_miasma" }[e[2]];
      if (px) { const h = bbFx(px, feet(t), t, .9 * s); wait(1100).then(() => h.stop(300)).catch(() => {}); } bloom(c, 110 * s, e[1], 380); sparks(c, 10, e[1], .9);
      if (e[2] === "poison") { tkSmoke(c, { n: 10, s: t.s * 1.2, rgb: "110,200,80" }); addP("hit", { x: c.x, y: c.y, life: 1100, draw: (cx, p, u) => glow(cx, p.x, p.y, 50 * t.s, "170,90,230", .5 * Math.sin(u * Math.PI)) }); }
      if (tv(C, "inf") === 8) { await wait(240); for (let i = 0; i < 7; i++) fly({ x: c.x + rnd(-20, 20), y: c.y + rnd(-20, 20) }, center(a), { ms: rnd(420, 620), ease: EASE.in, arc: rnd(-60, 60), draw: (cx) => glow(cx, 0, 0, 8, e[1], .9) }).catch(() => {});
        await wait(560); sfx("Heal3", .3); flashActor(a, "#ff8aa0", 300).catch(() => {}); gameNum(a, Math.round(tv(C, "dmg") / 2), { kind: "gain" }); }
      await wait(900); } },
  ] });

// ═════════ Magicannon — a virtual heavy attack (Physical, +10). Drill / Air Anchor / Full Metal Field feel.
def("magicannon", { status: "approved", changes: [{"id":"r2-sprite","re":"good, but can you use an asset sprite instead of draw in code for the cannon, remove the Machine sfx","text":"The cannon is now the AL-Type Magic Cannon icon from our FFBE weapon art (Forge: Item Icon/Weapon/FF Brave Exvius Weapon/Gun/Icon-AL-Type_Magic_Cannon.webp), turned level on the shoulder with a cyan glow; it kicks back with the recoil. Machine sfx removed (Equip2 stays on the hoist). New sliders place it: size, forward offset, height, muzzle reach."}], who: "zarg", boss: "tin", foes: 1, name: "Magicannon", icon: "i_tin", tag: "Gadgets · a magitech cannon shot",
  intro: "Zarg hoists a teal magitech cannon onto his shoulder (round 2: the AL-Type Magic Cannon art from our FFBE weapon icons, Item Icon/Weapon/FF Brave Exvius Weapon/Gun). Cyan rings spin up along the barrel, a red lock-on closes on the target, and it fires one heavy white-gold beam. He slides back from the recoil, a hot shell casing pops out, and grey gunsmoke hangs at the muzzle.",
  rules: "Accuracy check like an attack (the game's). Miss = the beam goes wide past the target and kicks up dirt behind it.",
  tune: [TO("res", "Result", RES_ONE, 0), T("csize", "Cannon size (%)", 120, 50, 180, 5), T("cx", "Cannon forward offset (px)", 40, 0, 120, 2), T("cy", "Cannon height (% of body)", 76, 40, 95, 1), T("mz", "Muzzle reach past the cannon (px)", 90, 20, 160, 2), T("charge", "Spin-up (ms)", 700, 300, 1400, 20), T("beam", "Beam width (px)", 34, 12, 70, 2), T("recoil", "Recoil slide (px)", 40, 0, 90, 2), T("shk", "Shake (px)", 16, 0, 36, 1), T("dmg", "Damage, example", 32, 10, 60, 1)],
  beats: [
    { name: "Hoist", note: "the cannon on the shoulder", run: async (C) => { const a = WA(); C.r = bbResults(C, [ORC])[0]; sfx("Equip2", .35);
      const h = tv(C, "csize") / 100 * hgt(a) * .62, L = face(a) < 0;   // the icon's muzzle points up-left: turn it level along the facing
      C.can = sprite(M.sprites.magicannon, $("ffx"), { x: OX(a) + face(a) * tv(C, "cx") * a.s, y: OY(a) - hgt(a) * tv(C, "cy") / 100 + h * .5, h, flip: L ? 1 : -1, opacity: 0, z: 4050, filter: "drop-shadow(0 0 6px rgba(120,225,255,.7))" });
      C.can.set({ rot: L ? -42 : 42, sx: .6, sy: .6 }); C.can.fade(1, 200).catch(() => {}); await tween(240, EASE.out, (u) => C.can.set({ sx: lerp(.6, 1, u), sy: lerp(.6, 1, u) })); await lean(a, -6 * a.baseFlip, 120); } },
    { name: "Spin-up", note: "cyan rings, a red lock-on", run: async (C) => { const a = WA(), t = ORC, ms = tv(C, "charge"), m = { x: OX(a) + face(a) * (tv(C, "cx") + tv(C, "mz")) * a.s, y: OY(a) - hgt(a) * tv(C, "cy") / 100 - 4 * a.s }; C.m = m;
      sfx("ChargingA", .4); reticle(center(t), { rgb: TK_LOCK, ms: ms * .9, hold: 120 });
      addP("hit", { x: m.x, y: m.y, life: ms, draw: (c, p, u) => { for (let i = 0; i < 3; i++) { const k = (u * 3 + i / 3) % 1; c.strokeStyle = `rgba(${TK_CYAN},${(1 - k) * .9})`; c.lineWidth = 3; c.beginPath(); c.ellipse(p.x - face(a) * 70 * a.s * k, p.y, 8 + 4 * k, 20 + 10 * (1 - k), 0, 0, Math.PI * 2); c.stroke(); } glow(c, p.x, p.y, 20 + 40 * u, TK_CYAN, .5 + .4 * u); } });
      await wait(ms); } },
    { name: "Fire", gate: true, note: "one heavy beam, recoil, smoke", run: async (C) => { const a = WA(), t = ORC, m = C.m, hit = C.r.hit, q = hit ? center(t) : { x: OX(t) - face(a) * 260, y: OY(t) - 10 }, bw = tv(C, "beam") * a.s;
      sfx("Laser2", .5); sfx("Explosion2", .35); flash("#fff6dc", .45, 20, 220).catch(() => {}); markGate();
      addP("hit", { x: m.x, y: m.y, life: 420, draw: (c, p, u) => { const k = 1 - EASE.out(u); c.strokeStyle = `rgba(${TK_TRACE},${k})`; c.lineWidth = bw * k + 2; c.lineCap = "round"; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
        c.strokeStyle = `rgba(255,255,255,${k})`; c.lineWidth = bw * .35 * k + 1; c.stroke(); glow(c, p.x, p.y, 60 * k, TK_TRACE, .8); } });
      slide(a, -face(a) * tv(C, "recoil") * a.s, 120, a.dy).catch(() => {}); { const x0 = C.can.x; C.can.move(x0 - face(a) * tv(C, "recoil") * a.s, C.can.y, 120, EASE.out).then(() => C.can.move(x0 - face(a) * tv(C, "recoil") * a.s * .8, C.can.y, 200)).catch(() => {}); } lean(a, -14 * a.baseFlip, 90).then(() => lean(a, 0, 260)).catch(() => {}); shake(tv(C, "shk"), 380).catch(() => {});
      fly(m, { x: m.x - face(a) * 70, y: m.y + 80 }, { ms: 520, arc: 70, spin: 20, draw: (c) => { c.fillStyle = "#d9a441"; c.fillRect(-3, -6, 6, 12); glow(c, 0, 0, 8, TK_FIRE, .6); } }).then(() => sfx("Switch3", .25)).catch(() => {});
      tkSmoke(m, { n: 8, s: a.s });
      if (hit) { await wait(60); clip("001_hit_physical", q, { scale: t.s * 1.2, z: 4000 }); bbFx("dark_explosion", feet(t), t, .7, {}); clip("gg_burst_anim02", q, { scale: t.s * .6, blend: "screen", filter: "sepia(1) saturate(5) hue-rotate(-15deg) brightness(1.2)" });
        sfx("SE_EXPLODE", .45); gameNum(t, tv(C, "dmg"), { crit: C.r.crit }); hitReact(t, "strong"); impactRays(q, 14, 14, 260 * t.s, 340, TK_FIRE); tkSmoke(feet(t), { n: 10, s: t.s * 1.3 }); await hitstop(120); }
      else { await wait(80); gameNum(t, 0, { kind: "miss" }); dustBurst(q, { n: 12, s: 1 }); sfx("Earth1", .3); }
      await wait(700); } },
    { name: "Stow", run: async (C) => { const a = WA(); sfx("Equip1", .3); await C.can.fade(0, 220); C.can.remove(); await goHome(a, 300); await wait(250); } },
  ] });

// ═════════ Magicsphere — 2 IP: a prototype sphere casts one stored spell for free, then is destroyed.
def("magicsphere", { status: "approved", changes: [{"id":"r2-magic3","re":"remove the Magic3 sfx","text":"Removed from the hover. The sphere hums silently, then Break + Flash2 on the crack."}], who: "zarg", boss: "tin", foes: 1, name: "Magicsphere", icon: "i_tin", tag: "Gadgets · a prototype casts a stored spell",
  intro: "Zarg tosses a gear-orb ahead of him. In the air it unfolds into a spinning sphere with three rings (the turret deploy, a cyan beam drops it into place), hums, flashes, and cracks apart. Then the stored spell's own animation plays (a stand-in here: a fire bolt).",
  rules: "The spell follows its normal rules (MP, Magic Check); its animation is the spell's own. This animation is only the sphere's release.",
  tune: [T("hover", "Hover hum (ms)", 520, 200, 1000, 20), T("size", "Sphere size (%)", 100, 60, 160, 10)],
  beats: [
    { name: "Deploy", note: "a gear-orb, a cyan beam drops it in", run: async (C) => { const a = WA(), s = tv(C, "size") / 100, p = { x: OX(a) + face(a) * 170 * a.s, y: OY(a) - hgt(a) * .9 }; C.p = p; sfx("SE_SWINGA", .3);
      await fly(hand(a), p, { ms: 380, arc: 80, spin: 10, draw: (c) => { c.fillStyle = "#c9a24a"; c.beginPath(); c.arc(0, 0, 9, 0, Math.PI * 2); c.fill(); } });
      sfx("Teleport", .35); sfx("Computer", .3); addP("hit", { x: p.x, y: p.y, life: 420, draw: (c, q, u) => { const k = Math.sin(u * Math.PI); c.fillStyle = `rgba(${TK_CYAN},${.4 * k})`; c.fillRect(q.x - 18 * k, 0, 36 * k, q.y + 30); } });
      C.sp = { on: true }; addP("hit", { x: p.x, y: p.y, life: 9000, draw: (c, q, u) => { if (!C.sp.on) return; const t = u * 9000, r = 22 * a.s * s; glow(c, q.x, q.y, r * 2.2, TK_CYAN, .45);
        c.fillStyle = "#2b6f6a"; c.beginPath(); c.arc(q.x, q.y, r, 0, Math.PI * 2); c.fill(); c.fillStyle = "rgba(160,255,240,.9)"; c.beginPath(); c.arc(q.x, q.y, r * .35, 0, Math.PI * 2); c.fill();
        for (let i = 0; i < 3; i++) { c.strokeStyle = `rgba(${i === 1 ? "201,162,74" : TK_CYAN},.9)`; c.lineWidth = 2.5; c.beginPath(); c.ellipse(q.x, q.y, r * 1.7, r * .45, t / 300 + i * 1.05, 0, Math.PI * 2); c.stroke(); } } });
      await wait(400); } },
    { name: "Release", gate: true, note: "hum, flash, it cracks apart", run: async (C) => { await wait(tv(C, "hover")); markGate(); sfx("Break", .45); sfx("Flash2", .3); C.sp.on = false; flash("#e6fffb", .3, 20, 200).catch(() => {});
      shards("hit", C.p, "160,255,240", 14, .6); bloom(C.p, 90, TK_CYAN, 340); tkSmoke(C.p, { n: 5 }); await wait(260); } },
    { name: "The spell (stand-in)", note: "the stored spell's own animation", run: async () => { const t = ORC; sfx("Fire1", .4); await fly(hand(WA()), center(t), { ms: 360, draw: (c) => { glow(c, 0, 0, 26, TK_FIRE, .9); } }); clip("003_hit_fire", center(t), { scale: t.s }); gameNum(t, 25, { element: "fire" }); hitReact(t, "normal"); await wait(700); } },
  ] });

// ═════════ Magitech Override — 10 MP, opposed INS + INS vs a soldier-rank construct: control it until the end of the scene.
def("override", { status: "approved", who: "zarg", boss: "tin", foes: 1, name: "Magitech Override", icon: "i_tin", tag: "Gadgets · take over a construct",
  intro: "Zarg flicks a small clamp-drone at the construct (the orc stands in). It latches on and teal circuit lines crawl over the body while a hologram ring spins under it. Success: its red eye-light turns teal and it turns around to face its old allies. Failure: sparks, a short-circuit pop, the clamp falls off.",
  rules: "Opposed INS + INS. The new side is the game's own (allegiance override); this only shows the takeover.",
  tune: [TO("res", "Opposed check", ["Won: it switches sides", "Lost: the clamp pops off"], 0), T("crawl", "Circuit crawl (ms)", 900, 400, 1600, 20), T("arc", "Clamp throw height (px)", 100, 40, 200, 10)],
  beats: [
    { name: "The clamp", note: "a drone flies and latches on", run: async (C) => { const a = WA(), t = ORC; C.won = moveCheck(t, () => ({ hit: tv(C, "res") === 0 })).hit; sfx("SE_SWINGA", .3); sfx("Computer", .25);
      await fly(hand(a), center(t), { ms: 420, arc: tv(C, "arc"), spin: 8, draw: (c) => { c.fillStyle = "#3a3f46"; c.fillRect(-9, -6, 18, 12); c.fillStyle = `rgb(${TK_CYAN})`; c.fillRect(-3, -3, 6, 6); } });
      sfx("SE_CATCHA", .45); sparks(center(t), 6, TK_CYAN, .6); } },
    { name: "Circuits", note: "teal lines crawl, a holo ring spins", run: async (C) => { const t = ORC, c = center(t), ms = tv(C, "crawl"), segs = Array.from({ length: 9 }, () => [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)]);
      sfx("Electrocardiogram", .3); sfx("Paralyze2", .25); ring(feet(t), { rgb: TK_CYAN, r0: 140, r1: 50, ms, w: 3, s: t.s });
      addP("hit", { x: c.x, y: c.y, life: ms, draw: (cx, p, u) => { cx.strokeStyle = `rgba(${TK_TEAL},${.9 * Math.min(1, u * 3)})`; cx.lineWidth = 2; const W2 = wid(t) * .5, H2 = hgt(t) * .45;
        for (const [x0, y0, x1, y1] of segs) { const k = Math.min(1, u * 1.6); cx.beginPath(); cx.moveTo(p.x + x0 * W2, p.y + y0 * H2); cx.lineTo(p.x + lerp(x0, x1, k) * W2, p.y + y0 * H2); cx.lineTo(p.x + lerp(x0, x1, k) * W2, p.y + lerp(y0, y1, k) * H2); cx.stroke(); } } });
      bbShiver(t, ms * .8).catch(() => {}); await wait(ms); } },
    { name: "Override", gate: true, note: "teal eyes and a turn, or a pop", run: async (C) => { const t = ORC, eye = { x: OX(t) + face(t) * wid(t) * .12, y: OY(t) - hgt(t) * .82 }; markGate();
      if (C.won) { sfx("Neon", .4); sfx("Up1", .3); addP("hit", { x: eye.x, y: eye.y, life: 900, draw: (cx, p, u) => { const k = u < .3 ? 1 - u / .3 : 0; glow(cx, p.x, p.y, 16, TK_LOCK, k); glow(cx, p.x, p.y, 18, TK_TEAL, 1 - k); } });
        flashActor(t, "#5ae1c8", 500).catch(() => {}); await wait(320); sfx("SE_manto", .35); await squash(t, .05, 1, 120); await squash(t, -1, 1, 140); ring(feet(t), { rgb: TK_TEAL, r0: 20, r1: 120, ms: 500, w: 5, s: t.s }); await wait(700); }
      else { sfx("SE_HITRAI", .4); sfx("Break", .3); sparks(center(t), 18, TK_CYAN, 1.1); flash("#d9fffb", .25, 20, 160).catch(() => {}); hitReact(t, "normal"); tkSmoke(center(t), { n: 6, s: t.s });
        fly(center(t), { x: OX(t) + 40, y: OY(t) }, { ms: 380, arc: 60, spin: 12, draw: (c) => { c.fillStyle = "#3a3f46"; c.fillRect(-9, -6, 18, 12); } }).catch(() => {}); gameNum(t, 0, { kind: "miss" }); await wait(700); } } },
  ] });
