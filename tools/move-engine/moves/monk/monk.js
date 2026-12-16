// ═════════ Monk (Low Fantasy Atlas) — Soul Bead arts. Loads after head.js. HOST-NEUTRAL (move-engine).
// Blanche casts. One visual language for the class: a mala of Soul Beads turns round her waist (Core beads white-gold,
// Resolve beads sky blue, a faint gold thread between them). Every move opens the same way (mkOpen: the ring fades in,
// palms together, a little incense drifting up, the beads she spends brighten) and then RELEASES those beads: they leave
// the ring and become the move (healing orbs, spirit bolts, a hexagon ward, a string of beads on the weapon).
// Calm palette: white-gold, sky blue, a soft jade for life. No text, no cut-ins: numbers, MISS and the heal are the game's own.
// Everything is drawn from each particle's own clock (no shared state changed later), so the game's dry run records it as is.
// The game's take (play_animation variant JSON), see the port notes at each move:
//   { n, lim, kinds: "ccr…", split: [ { hp, mp, hpHit, mpHit } | count, … per target ], take: "absorb", sl, wpn, atk }
const MK_CORE = "255,230,160", MK_RES = "125,195,255", MK_WHITE = "255,252,236", MK_HP = "255,222,140", MK_MP = "80,165,255", MK_JADE = "140,240,180", MK_INC = "238,224,196";
const MK_GV = (() => { if (TF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const MKB = () => WA();
const mkOB = (u) => (EASE.outBack ? EASE.outBack(u) : EASE.outCubic(u));
const mkChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .56 });
const mkOver = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * 1.14 });
const MK_RES1 = ["Hit", "Critical", "Miss"];
// shared sliders
const MK_TB = (d = 3) => T("beads", "Beads released", d, 1, 6, 1);
const MK_TN = (d = 2) => T("n", "Targets (the beads split among them)", d, 1, 3, 1);
const MK_TL = () => T("lim", "Soul Bead limit (beads on the ring)", 6, 3, 6, 1);
const MK_TK = () => TO("kind", "Released beads are", ["Core (white-gold)", "Resolve (blue)", "Mixed"], 0);
const MK_TOPEN = () => T("open", "Ring appears, palms together (ms)", 520, 250, 1000, 10);
const MK_TRING = () => [T("ringsz", "Ring size (%)", 100, 60, 160, 5), T("bsz", "Bead size (%)", 100, 60, 180, 5), T("spin", "Ring turn time (ms)", 3600, 1800, 8000, 100)];
const MK_TPE = () => T("parts", "Particle density (%)", 100, 0, 250, 10);

// ── beads: how many, which kinds, where they sit on the ring
const mkCnt = (x) => (typeof x === "number" ? x : x ? (+x.hp || 0) + (+x.mp || 0) + (+x.n || 0) : 0);
const mkN = (C) => { if (MK_GV) { if (MK_GV.n != null) return Math.max(1, +MK_GV.n); if (Array.isArray(MK_GV.split)) return Math.max(1, MK_GV.split.reduce((s, x) => s + mkCnt(x), 0)); } return Math.max(1, tv(C, "beads") || 1); };
const mkLim = (C, n) => Math.max(n, MK_GV && MK_GV.lim ? +MK_GV.lim : (tv(C, "lim") || 6));
function mkKinds(C, lim, rel) { const k = tv(C, "kind") || 0, out = [];
  for (let i = 0; i < lim; i++) out.push(k === 1 ? "r" : k === 2 ? (i % 2 ? "r" : "c") : "c");
  const g = MK_GV && MK_GV.kinds; if (g) { const s = Array.isArray(g) ? g : String(g).split(""); rel.forEach((ri, j) => { out[ri] = s[j] === "r" ? "r" : "c"; }); }
  else if (k === 2) rel.forEach((ri, j) => { out[ri] = j % 2 ? "r" : "c"; });
  return out; }
const mkRGB = (kind) => (kind === "r" ? MK_RES : MK_CORE);
function mkGeo(C, a) { const k = (tv(C, "ringsz") || 100) / 100, rx = (wid(a) * .55 + 34 * a.s) * k;
  return { a, cx: OX(a), cy: OY(a) - (a.lift || 0) - hgt(a) * .46, rx, ry: rx * .3, br: 8 * a.s * (tv(C, "bsz") || 100) / 100, per: tv(C, "spin") || 3600 }; }
const mkPos = (G, i, lim, tau) => { const an = i * Math.PI * 2 / lim + tau / G.per * Math.PI * 2; return { x: G.cx + Math.cos(an) * G.rx, y: G.cy + Math.sin(an) * G.ry, z: Math.sin(an) }; };
// one bead of light
function mkBead(c, x, y, r, rgb, al) { if (al <= 0) return; glow(c, x, y, r * 3.2, rgb, .3 * al); glow(c, x, y, r * 1.5, rgb, .9 * al); glow(c, x, y, r * .62, MK_WHITE, Math.min(1, al)); }
// the ring for ms (from ring time tau0): beads in front of her over the body, the back half under it, a faint thread between
function mkRingSeg(C, idx, ms, { tau0 = C.rt, fin = 0, fout = 0, lit = null, litAt = 0, thread = true } = {}) { const G = C.G, lim = C.lim, K = C.kinds;
  for (const front of [false, true]) addP(front ? "hit" : "ground", { x: G.cx, y: G.cy, life: ms, draw: (c, p) => { const tm = p.t;
    const al = Math.min(1, fin ? tm / fin : 1) * (fout && tm > ms - fout ? Math.max(0, (ms - tm) / fout) : 1); if (al <= 0) return;
    if (thread && idx.length > 1) { c.strokeStyle = `rgba(${MK_CORE},${.32 * al})`; c.lineWidth = 1.6 * G.a.s; c.beginPath(); c.ellipse(G.cx, G.cy, G.rx, G.ry, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); c.stroke(); }
    for (const i of idx) { const q = mkPos(G, i, lim, tau0 + tm); if ((q.z >= 0) !== front) continue; const d = .55 + .45 * (q.z + 1) / 2;
      let r = G.br * (fin && tm < fin ? Math.max(.01, mkOB(Math.min(1, tm / fin))) : 1), b = 1;
      if (lit && lit.includes(i) && tm > litAt) { const v = Math.min(1, (tm - litAt) / 220); b = 1 + .45 * v; r *= 1 + .3 * v; }
      mkBead(c, q.x, q.y, r, mkRGB(K[i]), al * d * b); } } });
}
// soft incense motes drifting up round her (calm, slow)
function mkIncense(C, a, ms) { for (let i = 0; i < nP(C, 8); i++) { const x = OX(a) + rnd(-.6, .6) * wid(a), y = OY(a) - rnd(.05, .5) * hgt(a), del = rnd(0, ms * .4);
  addP("hit", { x, y, life: ms, draw: (c, p) => { const t = p.t - del; if (t < 0) return; const v = t / (ms - del); glow(c, x + Math.sin(v * 5 + i) * 6 * a.s, y - v * 70 * a.s, 3.2 * a.s, MK_INC, .55 * Math.sin(v * Math.PI)); } }); } }
// a bead (or spirit orb) flying along a soft curve with a short tail; resolves when it arrives
function mkFly(from, to, ms, { rgb = MK_CORE, ctrl = null, arc = 50, r = 6, delay = 0, ease = EASE.sine } = {}) {
  const mid = ctrl || { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - arc };
  const at = (u) => ({ x: (1 - u) * (1 - u) * from.x + 2 * (1 - u) * u * mid.x + u * u * to.x, y: (1 - u) * (1 - u) * from.y + 2 * (1 - u) * u * mid.y + u * u * to.y });
  addP("hit", { x: from.x, y: from.y, life: ms + delay, draw: (c, p) => { const t = p.t - delay; if (t < 0) { mkBead(c, from.x, from.y, r, rgb, 1); return; }
    const u = ease(Math.min(1, t / ms)); for (let k = 1; k <= 5; k++) { const z = at(Math.max(0, u - k * .03)); glow(c, z.x, z.y, r * (1.5 - k * .2), rgb, .3 * (1 - k / 6)); }
    const q = at(u); mkBead(c, q.x, q.y, r, rgb, 1); } });
  return wait(ms + delay);
}
// small motes a bead breaks into (a miss, a crack)
function mkMotes(C, pt, rgb, n, s) { for (let i = 0; i < nP(C, n); i++) addP("hit", { x: pt.x, y: pt.y, vx: rnd(-.12, .12), vy: rnd(-.14, -.02), drag: .985, life: rnd(500, 900), r: rnd(2, 3.5) * s, draw: (c, p, u) => glow(c, p.x, p.y, p.r * 2.4, rgb, .85 * (1 - u)) }); }

// ── the opening every Monk move shares: the ring fades in, palms together (or the weapon raised), the spent beads brighten
async function mkOpen(C, { raise = false } = {}) { const a = MKB(), n = mkN(C), ms = tv(C, "open");
  C.n = n; C.lim = C.full ? n : mkLim(C, n); C.rel = Array.from({ length: n }, (_, j) => Math.round(j * C.lim / n) % C.lim); C.kinds = mkKinds(C, C.lim, C.rel);
  C.rest = [...Array(C.lim).keys()].filter((i) => !C.rel.includes(i)); C.G = mkGeo(C, a); C.rt = 0;
  sfx("Saint3", .2); mkRingSeg(C, [...Array(C.lim).keys()], ms, { fin: ms * .55, lit: C.rel, litAt: ms * .62 });
  flashActor(a, "#fff0c4", ms).catch(() => {}); squash(a, .98, 1.03, ms * .5).then(() => squash(a, 1, 1, ms * .4)).catch(() => {});
  if (raise) { lean(a, -6 * a.baseFlip, ms * .6).catch(() => {}); liftTo(a, 5 * a.s, ms * .6).catch(() => {}); }
  else { lean(a, -3 * a.baseFlip, ms * .5).catch(() => {}); const ch = mkChest(a);
    addP("hit", { x: ch.x + face(a) * 6 * a.s, y: ch.y, life: ms + 220, draw: (c, p, u) => { const s = Math.sin(Math.min(1, u * 1.4) * Math.PI * .5) * (u > .8 ? (1 - u) / .2 : 1); glow(c, p.x, p.y, 22 * a.s * s, MK_CORE, .65 * s); glow(c, p.x, p.y, 7 * a.s * s, MK_WHITE, .9 * s); } }); }
  mkIncense(C, a, ms + 900);
  await wait(ms); C.rt = ms; }
// the beads not spent keep turning, then fade
const mkRest = (C, ms) => { if (C.rest.length) mkRingSeg(C, C.rest, ms, { fout: 420 }); };

// ── who gets which bead: round the targets in turn. Game: split[i] per target ({ hp, mp } or a count)
function mkPlan(C, list, mpN = 0) { const out = [], g = MK_GV && Array.isArray(MK_GV.split) ? MK_GV.split : null;
  if (g) { const q = list.map((t, i) => { const s = g[i]; const hp = typeof s === "number" ? s : s ? (+s.hp || 0) + (+s.n || 0) : 0, mp = s && typeof s === "object" ? +s.mp || 0 : 0;
      return [...Array(hp).fill(false), ...Array(mp).fill(true)]; });
    for (let k = 0; out.length < C.n && k < 12; k++) q.forEach((arr, i) => { if (k < arr.length && out.length < C.n) out.push({ t: list[i], ti: i, mp: arr[k] }); }); }
  else for (let j = 0; j < C.n; j++) out.push({ t: list[j % list.length], ti: j % list.length, mp: j >= C.n - mpN });
  out.forEach((b, j) => { b.j = j; b.ri = C.rel[j]; b.kind = C.kinds[C.rel[j]]; });
  return out; }
const mkLastOf = (plan) => { const m = new Map(); plan.forEach((b) => m.set(b.t, b.j)); return m; };

// ───────── Soul Renewal: each bead restores 10 HP or MP (12 at Lv 20, 15 at Lv 40) to up to three creatures
def("mk_renewal", { who: "blanche", boss: "mnk", side: "ally", foes: 1, name: "Soul Renewal", icon: "ic_soul-renewal",
  tag: "Skill · you or up to three creatures · 2 MP per bead · each bead restores 10 HP or MP (12 at Lv 20, 15 at Lv 40)",
  intro: "Blanche presses her palms together and the ring of Soul Beads round her waist glows. The beads she spends lift off the ring and gather above her head as small spirit orbs, then drift down in soft arcs to each target and sink in with the game's heal: a jade glow for HP, a blue one for MP.",
  rules: "The ◆ beat is the first target's restore (its numbers land as its last orb sinks in). The beads go round the targets in turn; the MP slider says how many of them restore MP.",
  tune: [MK_TB(3), MK_TN(2), TO("self", "Blanche among the targets", ["No", "Yes"], 0), T("mp", "Beads that restore MP", 1, 0, 6, 1), MK_TL(), MK_TK(), MK_TOPEN(),
    T("rise", "Orbs lift off the ring (ms)", 440, 200, 900, 10), T("drift", "Orb drift to the target (ms)", 640, 300, 1200, 20), T("gap", "Gap between orbs (ms)", 150, 40, 400, 10),
    T("per", "HP / MP per bead (page)", 10, 10, 15, 1), T("hold", "Hold after (ms)", 600, 200, 1400, 20), ...MK_TRING(), MK_TPE()],
  beats: [
    { name: "Release", note: "the bead ring fades in round Blanche, palms together, the spent beads brighten", run: async (C) => { await mkOpen(C);
      const a = MKB(), self = tv(C, "self") === 1, L = TF_PAGE ? [...(self ? [a] : []), ...tfAllies()].slice(0, Math.max(1, tv(C, "n"))) : TARGETS;
      C.L = L.slice(0, Math.max(1, Math.min(L.length, C.n))); C.P = mkPlan(C, C.L, Math.min(C.n, tv(C, "mp") || 0)); } },
    { name: "Spirit orbs", note: "the spent beads lift off the ring and gather above her head", run: async (C) => { const a = MKB(), R = tv(C, "rise"), over = mkOver(a), r = C.G.br * 1.3;
      sfx("Saint5", .3); mkRest(C, R + (C.n - 1) * tv(C, "gap") + tv(C, "drift") + tv(C, "hold") + 200);
      C.spot = C.P.map((b) => ({ x: over.x + (b.j - (C.n - 1) / 2) * 20 * a.s, y: over.y + (b.j % 2) * 9 * a.s }));
      C.P.forEach((b) => { mkFly(mkPos(C.G, b.ri, C.lim, C.rt), C.spot[b.j], R, { rgb: mkRGB(b.kind), arc: 30 * a.s, r }); });
      await wait(R); } },
    { name: "Restore", gate: true, note: "the orbs drift down to each target and sink in with the heal, jade for HP, blue for MP", run: async (C) => { const D = tv(C, "drift"), G = tv(C, "gap"), last = mkLastOf(C.P), per = tv(C, "per");
      let gated = false;
      C.P.forEach((b) => { const t = b.t, rgb = b.mp ? MK_MP : MK_JADE; mkFly(C.spot[b.j], mkChest(t), D, { rgb, arc: 70 * t.s, r: C.G.br * 1.3, delay: b.j * G });
        (async () => { await wait(b.j * G + D); const c0 = mkChest(t); sfx("Heal3", .2); bloom(c0, 42 * t.s, rgb, 420); twinkles(c0, { n: nP(C, 4), r: 34 * t.s, rgb });
          if (last.get(t) !== b.j) return; if (!gated) { gated = true; markGate(); }
          const mine = C.P.filter((x) => x.t === t), hp = mine.filter((x) => !x.mp).length, mp = mine.length - hp;
          flashActor(t, hp ? "#c8ffd8" : "#b8dcff", 420).catch(() => {});
          if (hp) { clip("041_heal_one_1", feet(t), { scale: t.s }); if (TF_PAGE) gameNum(t, hp * per, { kind: "gain" }); }
          if (mp) { const g = bbFx("gm_mp", feet(t), t, 1); tfStopAfter(g, 1100, 300); if (TF_PAGE) { if (hp) await wait(220); gameNum(t, mp * per, { kind: "gain", resource: "mp" }); } } })().catch(() => {}); });
      await wait((C.n - 1) * G + D + 320); } },
    { name: "Settle", note: "the beads she kept turn on and fade", run: async (C) => { lean(MKB(), 0, 300).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ───────── Spirit Shot: DEX + WLP · each bead SL × 4 HP (vs Defense) or MP (vs Magic Defense) · ignores Resistances
def("mk_shot", { who: "blanche", boss: "mnk", foes: 3, name: "Spirit Shot", icon: "ic_spirit-shot",
  tag: "Skill · ranged attack on enemies · 2 MP per bead · each bead SL × 4 HP (vs Defense) or MP (vs Magic Defense) · ignores Resistances",
  intro: "Blanche sweeps an open palm and the beads she spends spin out of her ring into a small turning wheel in front of her, each taking its aim's colour (white-gold for HP, blue for MP). They fire one by one as spirit bolts on curved paths; each hit is a small ki burst ring, a miss flies past and fizzles into motes.",
  rules: "The ◆ beat is the first target's numbers (each target's numbers land with its last bead). HP beads check Defense and MP beads Magic Defense on the same roll, so one target can take one and dodge the other.",
  tune: [MK_TB(4), MK_TN(2), T("mp", "Beads aimed at MP (vs Magic Defense)", 1, 0, 6, 1), TO("res", "Result", ["All hit", "The second target dodges", "MP beads miss (Magic Defense holds)", "All miss"], 0), MK_TL(), MK_TK(), MK_TOPEN(),
    T("sweep", "Palm sweep, beads spin out (ms)", 380, 200, 800, 10), T("wheel", "Bead wheel turns (ms)", 420, 150, 1000, 10), T("gap", "Gap between bolts (ms)", 130, 50, 400, 10), T("bolt", "Bolt flight (ms)", 320, 150, 700, 10),
    T("curve", "Path curve (%)", 100, 0, 200, 10), T("per", "Damage per bead (page, SL × 4)", 8, 4, 8, 4), T("hold", "Hold after (ms)", 600, 200, 1400, 20), ...MK_TRING(), MK_TPE()],
  beats: [
    { name: "Release", note: "the bead ring fades in round Blanche, palms together, the spent beads brighten", run: async (C) => { await mkOpen(C);
      const L = ccTargets(C); C.L = L.slice(0, Math.max(1, Math.min(L.length, C.n))); C.P = mkPlan(C, C.L, Math.min(C.n, tv(C, "mp") || 0));
      const res = tv(C, "res"); C.R = C.L.map((t, i) => { const r = moveCheck(t, () => ({ hit: res !== 3 && !(res === 1 && i === 1) })), sp = MK_GV && Array.isArray(MK_GV.split) ? MK_GV.split[i] : null;
        return { hp: sp && sp.hpHit != null ? !!sp.hpHit : r.hit, mp: sp && sp.mpHit != null ? !!sp.mpHit : r.hit && !(TF_PAGE && res === 2) }; }); } },
    { name: "Bead wheel", note: "an open palm sweep; the beads spin out into a wheel in front of her and take their aim's colour", run: async (C) => { const a = MKB(), S = tv(C, "sweep"), Wt = tv(C, "wheel"), n = C.n, gap = tv(C, "gap");
      sfx("Wind1", .3); lean(a, 9 * a.baseFlip, S * .6).catch(() => {}); slide(a, a.dx + face(a) * 8 * a.s, S * .6, a.dy).catch(() => {});
      const W0 = { x: OX(a) + face(a) * (wid(a) * .55 + 46 * a.s), y: OY(a) - hgt(a) * .6 }, rw = (24 + 4 * n) * a.s, wp = (j, tau) => { const an = j * Math.PI * 2 / n + tau / 320; return { x: W0.x + Math.cos(an) * rw * .42, y: W0.y + Math.sin(an) * rw }; };
      C.wp = wp; C.Wt = Wt; mkRest(C, S + Wt + (n - 1) * gap + tv(C, "bolt") + tv(C, "hold") + 300);
      C.P.forEach((b) => { mkFly(mkPos(C.G, b.ri, C.lim, C.rt), wp(b.j, 0), S, { rgb: mkRGB(b.kind), arc: 24 * a.s, r: C.G.br });
        // on the wheel until its own shot (its colour shifts to the aim's)
        const life = Wt + b.j * gap, aim = b.mp ? MK_MP : MK_HP;
        addP("hit", { x: W0.x, y: W0.y, life: S + life, draw: (c, p) => { const tm = p.t - S; if (tm < 0) return; const q = wp(b.j, tm), v = Math.min(1, tm / 200); mkBead(c, q.x, q.y, C.G.br * (1 + .15 * v), v < 1 ? mkRGB(b.kind) : aim, 1); if (v < 1) mkBead(c, q.x, q.y, C.G.br, aim, v); } }); });
      addP("hit", { x: W0.x, y: W0.y, life: S + Wt + (n - 1) * gap, draw: (c, p) => { const tm = p.t - S; if (tm < 0) return; const al = Math.min(1, tm / 160) * .35; c.strokeStyle = `rgba(${MK_CORE},${al})`; c.lineWidth = 1.3 * a.s; c.beginPath(); c.ellipse(W0.x, W0.y, rw * .42, rw, 0, 0, Math.PI * 2); c.stroke(); glow(c, W0.x, W0.y, rw * .9, MK_CORE, al * .6); } });
      await wait(S + Wt); } },
    { name: "Volley", gate: true, note: "the bolts fire one by one on curved paths; ki burst rings on the hits, motes on the misses", run: async (C) => { const a = MKB(), gap = tv(C, "gap"), B = tv(C, "bolt"), cv = tv(C, "curve") / 100, per = tv(C, "per"), last = mkLastOf(C.P);
      let gated = false;
      C.P.forEach((b) => { const t = b.t, R = C.R[b.ti], hit = b.mp ? R.mp : R.hp, rgb = b.mp ? MK_MP : MK_HP, from = C.wp(b.j, C.Wt + b.j * gap), c0 = center(t);
        const to = hit ? { x: c0.x + rnd(-.12, .12) * wid(t), y: c0.y + rnd(-.15, .1) * hgt(t) } : { x: c0.x + face(a) * wid(t) * .9, y: c0.y - hgt(t) * .45 };
        const side = b.j % 2 ? 1 : -1, mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + side * (60 + 22 * (b.j % 3)) * a.s * cv - 30 * a.s };
        (async () => { await wait(b.j * gap); sfx("MagicMissile", .22); slide(a, a.dx - face(a) * 3 * a.s, 60, a.dy).catch(() => {}); await mkFly(from, to, B, { rgb, ctrl: mid, r: C.G.br * 1.1, ease: EASE.lin });
          if (hit) { ring(to, { rgb, r0: 6, r1: 54 * t.s, ms: 340, sy: 1, w: 3, layer: "hit" }); bloom(to, 34 * t.s, rgb, 300); sfx(b.mp ? "AbsorbElement" : "Blow1", b.mp ? .16 : .25); flashActor(t, b.mp ? "#9cc8ff" : "#fff2c8", 200).catch(() => {}); }
          else mkMotes(C, to, rgb, 6, t.s);
          if (last.get(t) !== b.j) return; if (!gated) { gated = true; markGate(); }
          const mine = C.P.filter((x) => x.t === t), hp = mine.filter((x) => !x.mp).length, mp = mine.length - hp;
          if ((hp && R.hp) || (mp && R.mp)) hitReact(t, "normal");
          if (hp && R.hp) gameNum(t, hp * per);
          if (mp && R.mp) { if (hp && R.hp) await wait(160); mkMotes(C, center(t), MK_MP, 10, t.s); gameNum(t, mp * per, { resource: "mp" }); }
          if (!(hp && R.hp) && !(mp && R.mp)) { gameNum(t, 0, { kind: "miss" }); sfx("Evasion1", .25); } })().catch(() => {}); });
      await wait((C.n - 1) * gap + B + 380); } },
    { name: "Settle", note: "Blanche lowers her palm; the beads she kept turn on and fade", run: async (C) => { const a = MKB(); lean(a, 0, 260).catch(() => {}); slide(a, 0, 260, a.dy).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ───────── Spiritual Fortress: reaction · each bead cuts SL × 2 damage off one creature's hit (before affinities)
// hexagon ward round a body: pointy-top hexagon, bead nodes on the vertices (bright = a bead), brighter with more beads
function mkHexGeo(C, t) { const k = (tv(C, "hexsz") || 100) / 100, m = tfMid(t), R = hgt(t) * .6 * k; return { cx: m.x, cy: m.y, R, Rx: Math.max(wid(t) * .62, R * .74), s: t.s, f: feet(t) }; }
const mkSlots = (m) => { const out = []; for (let q = 0; q < Math.min(6, m); q++) out.push(Math.round(q * 6 / Math.min(6, m)) % 6); return out; };
function mkHexDraw(c, H, m, { form = 1, al = 1, rip = -1, crack = -1, bright = 1, ground = false } = {}) { if (al <= 0) return;
  const B = Math.min(1, (.38 + .12 * m) * bright) * al, sc = .6 + .4 * mkOB(form), slots = mkSlots(m), V = [];
  if (ground) { c.save(); c.translate(H.f.x, H.f.y); c.scale(1, .3); c.strokeStyle = `rgba(${MK_CORE},${.5 * B * form})`; c.lineWidth = 2.5 * H.s; c.beginPath();
    for (let q = 0; q <= 6; q++) { const an = q * Math.PI / 3; c[q ? "lineTo" : "moveTo"](Math.cos(an) * H.Rx * 1.1 * sc, Math.sin(an) * H.Rx * 1.1 * sc); } c.stroke(); glow(c, 0, 0, H.Rx * sc, MK_CORE, .18 * B * form); c.restore(); return; }
  for (let q = 0; q < 6; q++) { const an = -Math.PI / 2 + q * Math.PI / 3; V.push({ x: H.cx + Math.cos(an) * H.Rx * sc, y: H.cy + Math.sin(an) * H.R * sc }); }
  const cr = crack < 0 ? 0 : crack, fade = 1 - cr;
  if (cr === 0) { const g = c.createRadialGradient(H.cx, H.cy, H.R * .15, H.cx, H.cy, H.R * sc); g.addColorStop(0, `rgba(${MK_CORE},${.06 * B})`); g.addColorStop(1, `rgba(${MK_CORE},${.28 * B})`);
    c.fillStyle = g; c.beginPath(); V.forEach((v, q) => c[q ? "lineTo" : "moveTo"](v.x, v.y)); c.closePath(); c.fill(); }
  // edges (cracking: each edge pulls apart from its neighbours and drifts outward)
  c.lineWidth = 2.6 * H.s; c.strokeStyle = `rgba(${MK_CORE},${.8 * B * fade})`;
  for (let q = 0; q < 6; q++) { const A = V[q], Z = V[(q + 1) % 6], mx = (A.x + Z.x) / 2 - H.cx, my = (A.y + Z.y) / 2 - H.cy, ml = Math.hypot(mx, my) || 1, o = cr * 16 * H.s, sh = cr * .3;
    c.beginPath(); c.moveTo(lerp(A.x, Z.x, sh) + mx / ml * o, lerp(A.y, Z.y, sh) + my / ml * o); c.lineTo(lerp(Z.x, A.x, sh) + mx / ml * o, lerp(Z.y, A.y, sh) + my / ml * o); c.stroke(); }
  if (cr === 0) { c.lineWidth = 1.1 * H.s; c.strokeStyle = `rgba(${MK_WHITE},${.3 * B})`; c.beginPath(); V.forEach((v, q) => c[q ? "lineTo" : "moveTo"](lerp(H.cx, v.x, .88), lerp(H.cy, v.y, .88))); c.closePath(); c.stroke(); }
  // the hit's ripple: a bright hexagon swelling out of the ward
  if (rip >= 0 && rip < 1) { const s2 = 1 + .22 * rip; c.lineWidth = 3.5 * H.s * (1 - rip); c.strokeStyle = `rgba(${MK_WHITE},${.9 * (1 - rip)})`; c.beginPath();
    V.forEach((v, q) => c[q ? "lineTo" : "moveTo"](H.cx + (v.x - H.cx) * s2, H.cy + (v.y - H.cy) * s2)); c.closePath(); c.stroke(); glow(c, H.cx, H.cy, H.R * .9, MK_WHITE, .25 * (1 - rip)); }
  // the vertices: a bead on each slot it holds, a faint dot on the rest
  V.forEach((v, q) => { if (slots.includes(q)) mkBead(c, v.x, v.y, 5.5 * H.s * (cr ? 1 - cr * .6 : 1), MK_CORE, Math.min(1, B * 1.4) * fade); else glow(c, v.x, v.y, 3 * H.s, MK_CORE, .35 * B * fade); });
}
// a ward for life ms: grows in over formMs (after delay), fades over its last fout ms
function mkHex(C, t, m, life, { delay = 0, formMs = 260, fout = 0, fin = 0 } = {}) { const H = mkHexGeo(C, t), br = (tv(C, "bright") || 100) / 100;
  for (const ground of [true, false]) addP(ground ? "ground" : "hit", { x: H.cx, y: H.cy, life, draw: (c, p) => { const tm = p.t - delay; if (tm < 0) return;
    const form = Math.min(1, formMs ? tm / formMs : 1), al = Math.min(1, fin ? tm / fin : 1) * (fout && p.t > life - fout ? Math.max(0, (life - p.t) / fout) : 1);
    mkHexDraw(c, H, m, { form, al, bright: br, ground }); } });
  return H; }
const mkFortTake = (C) => (MK_GV ? (MK_GV.take === "absorb" ? 2 : 0) : tv(C, "take"));
def("mk_fortress", { who: "blanche", boss: "mnk", side: "ally", foes: 1, name: "Spiritual Fortress", icon: "ic_spiritual-fortress",
  tag: "Reaction · you or up to three creatures · 2 MP per bead · each bead cuts SL × 2 off the incoming damage, before affinities",
  intro: "As an enemy readies its blow, Blanche's beads leap from her ring and snap into a hexagon of translucent bead-light round each creature she shields: one bead on each corner it holds, brighter with more beads. The preview take lets the hit land: a heavy thud and a ripple run through the ward, then its beads crack and fade.",
  rules: "The ◆ beat is the hexagons snapping shut (the reaction sets the damage cut there). The hit is a second take in the game (when the shielded creature is struck); on the page it is shown after an orc's stand-in swing.",
  tune: [MK_TB(4), MK_TN(2), TO("self", "Blanche among the shielded", ["No", "Yes"], 1), TO("take", "Take", ["Raise only (the reaction)", "Raise, then the hit lands (preview)"], 1), MK_TL(), MK_TK(), MK_TOPEN(),
    T("leap", "Beads leap to the creatures (ms)", 360, 180, 800, 10), T("snap", "Hexagon snaps shut (ms)", 260, 120, 600, 10), T("bright", "Brightness per bead (%)", 100, 40, 200, 10), T("hexsz", "Hexagon size (%)", 100, 70, 150, 5),
    T("swing", "Enemy swing (page stand-in, ms)", 720, 550, 1400, 10), T("ripple", "Ripple before the crack (ms)", 320, 150, 700, 10), T("crack", "Crack and fade (ms)", 520, 250, 1000, 10),
    T("sl", "Skill Level (page, × 2 per bead)", 3, 1, 3, 1), T("dmg", "Damage before the Fortress (page)", 30, 5, 80, 1), T("hold", "Hold (ms)", 700, 200, 1600, 20), ...MK_TRING(), MK_TPE()],
  beats: [
    ...ccSI("an orc readies a swing at the party", async (C) => { const o = ORC; sfx("Stare", .25); lean(o, -10 * o.baseFlip, 260).catch(() => {}); edgeGlint(o, { ms: 320, rgb: BB_RED }); await wait(380); }),
    { name: "Release", note: "the bead ring fades in round Blanche, palms together, the spent beads brighten", run: async (C) => { C.take = mkFortTake(C);
      const a = MKB(), self = tv(C, "self") === 1, L = TF_PAGE ? [...(self ? [a] : []), ...tfAllies()].slice(0, Math.max(1, tv(C, "n"))) : TARGETS;
      if (C.take === 2) { C.n = mkN(C); C.L = L; C.P = null; await wait(10); return; }
      await mkOpen(C); C.L = L.slice(0, Math.max(1, Math.min(L.length, C.n))); C.P = mkPlan(C, C.L); } },
    { name: "Fortress", gate: true, note: "the beads leap from her ring and snap into a hexagon of bead-light round each creature", run: async (C) => { if (C.take === 2) { await wait(10); return; }
      const a = MKB(), Lp = tv(C, "leap"), Sn = tv(C, "snap"), st = 40, n = C.n, F = Lp + st * (n - 1) + Sn + 200, W = TF_PAGE && C.take === 1 ? tv(C, "swing") : 0, hold = tv(C, "hold");
      sfx("Wind1", .2); lean(a, 6 * a.baseFlip, 200).catch(() => {});
      mkRest(C, F + (C.take === 1 ? W + tv(C, "ripple") + tv(C, "crack") : hold + 400));
      C.H = new Map(); C.cnt = new Map(); C.P.forEach((b) => C.cnt.set(b.t, (C.cnt.get(b.t) || 0) + 1));
      // each bead leaps to its corner of its creature's hexagon
      const seen = new Map(); C.P.forEach((b) => { const k = seen.get(b.t) || 0; seen.set(b.t, k + 1); const H = mkHexGeo(C, b.t), q = mkSlots(C.cnt.get(b.t))[k], an = -Math.PI / 2 + q * Math.PI / 3;
        mkFly(mkPos(C.G, b.ri, C.lim, C.rt), { x: H.cx + Math.cos(an) * H.Rx, y: H.cy + Math.sin(an) * H.R }, Lp, { rgb: mkRGB(b.kind), arc: 90 * a.s, r: C.G.br, delay: b.j * st, ease: EASE.outCubic }); });
      const first = C.L[0];
      C.L.forEach((t) => { const m = C.cnt.get(t) || 0; if (!m) return; const d = Lp + st * (n - 1);
        // raise only: hold then fade · preview: the struck one (the first) stays till the hit, the others fade after it
        const life = C.take === 1 ? (t === first ? F + W : F + W + tv(C, "ripple") + tv(C, "crack")) : F + hold + 400;
        C.H.set(t, mkHex(C, t, m, life, { delay: d, formMs: Sn, fout: C.take === 1 && t === first ? 0 : 400 })); });
      await wait(Lp + st * (n - 1)); markGate(); sfx("Shield1", .4); C.L.forEach((t) => { if (C.cnt.get(t)) { flashActor(t, "#fff0c4", 300).catch(() => {}); twinkles(tfMid(t), { n: nP(C, 4), r: 40 * t.s, rgb: MK_CORE }); } });
      await wait(Sn + 200); lean(a, 0, 260).catch(() => {}); } },
    ...ccSI("the orc's swing reaches the first shielded creature", async (C) => { if (C.take !== 1) { await wait(10); return; } const o = ORC, t = C.L[0], W = tv(C, "swing");
      await Promise.all([wait(W), (async () => { sfx("DashA", .35); await trailMove(o, front(t, 92).x, front(t, 92).y, Math.max(200, W - 320)); await lean(o, -14 * o.baseFlip, 120); sfx("wswing", .4); await lean(o, 16 * o.baseFlip, 80); })()]); }),
    { name: "Absorb (the hit, second take)", note: "a heavy thud and a ripple run through the ward, then its beads crack and fade", run: async (C) => {
      if (C.take === 0) { await wait(tv(C, "hold") + 400); return; }
      const Rp = tv(C, "ripple"), Ck = tv(C, "crack"), hitList = C.take === 2 ? C.L : [C.L[0]], per = 2 * (MK_GV && MK_GV.sl ? +MK_GV.sl : tv(C, "sl"));
      if (C.take === 2) markGate();
      sfx("Shield2", .45); sfx("Blow1", .3); shake(4, 220).catch(() => {}); flash("#fff6dc", .18, 20, 140).catch(() => {});
      hitList.forEach((t, i) => { const m = C.take === 2 ? mkCnt(MK_GV && Array.isArray(MK_GV.split) ? MK_GV.split[i] : 0) || 1 : C.cnt.get(t) || 1, H = mkHexGeo(C, t), L = Rp + Ck, br = (tv(C, "bright") || 100) / 100;
        addP("hit", { x: H.cx, y: H.cy, life: L, draw: (c, p) => { const tm = p.t; mkHexDraw(c, H, m, { al: C.take === 2 ? Math.min(1, tm / 80) : 1, rip: Math.min(1, tm / Rp), crack: tm < Rp ? -1 : (tm - Rp) / Ck, bright: br }); } });
        slide(t, -face(t) * 8 * t.s, 70, t.dy).then(() => slide(t, 0, 200, t.dy)).catch(() => {}); hitReact(t, "normal");
        if (TF_PAGE) gameNum(t, Math.max(0, tv(C, "dmg") - m * per));
        (async () => { await wait(Rp); sfx("Break", .3); mkSlots(m).forEach((q) => { const an = -Math.PI / 2 + q * Math.PI / 3, v = { x: H.cx + Math.cos(an) * H.Rx, y: H.cy + Math.sin(an) * H.R }; shards("hit", v, MK_CORE, nP(C, 5), .3); mkMotes(C, v, MK_CORE, 4, t.s); }); })().catch(() => {}); });
      await wait(Rp + Ck + 200); } },
    ...ccSI("the orc steps back", async (C) => { if (C.take !== 1) { await wait(10); return; } lean(ORC, 0, 160).catch(() => {}); await backHome(ORC, { quiet: true }); }),
  ] });

// ───────── Beaded Weapon (Heroic): the full set + 40 MP · the weapon gains +3 Accuracy and ignores Resistances; melee becomes ranged · free attack
const MK_WPN = ["Sword (melee: now ranged)", "Heavy (melee: now ranged)", "Spear (melee: now ranged)", "Bow (ranged)"];
def("mk_beaded", { who: "blanche", boss: "mnk", foes: 1, name: "Beaded Weapon", icon: "ic_beaded-weapon",
  tag: "Heroic skill · a full set of beads + 40 MP · the weapon gets +3 Accuracy and ignores Resistances; a melee weapon becomes ranged · a free attack",
  intro: "Blanche raises her weapon and every bead in her ring spirals in and locks onto it as a glowing string of beads, with a soft white flash. The weapon keeps a faint bead-glow. With the free attack she swings from where she stands: a melee weapon throws a crescent of bead-light to the target, a bow looses an arrow trailing beads.",
  rules: "The ◆ beat is the beads locking onto the weapon (the game sets Beaded Weapon there). The free attack's hit, result and damage are the attack's own.",
  tune: [T("beads", "Beads (the full set)", 6, 1, 6, 1), MK_TK(), MK_TOPEN(), T("spiral", "Beads spiral in (ms)", 720, 300, 1400, 20), T("turns", "Spiral turns", 2, 1, 4, 1), T("lock", "Lock and white flash (ms)", 380, 150, 800, 10),
    T("linger", "Weapon bead-glow shown (ms)", 2800, 1000, 6000, 100), TO("wpn", "Weapon", MK_WPN, 0), TO("atk", "Free attack", ["No", "Yes"], 1), TO("res", "Attack result", MK_RES1, 0),
    T("wave", "Bead wave / arrow flight (ms)", 380, 200, 800, 10), T("dmg", "Attack damage shown (page)", 22, 1, 99, 1), T("hold", "Hold after (ms)", 500, 200, 1400, 20), ...MK_TRING(), MK_TPE()],
  beats: [
    { name: "Release", note: "the full ring fades in round Blanche as she raises her weapon, every bead brightens", run: async (C) => { C.full = true; await mkOpen(C, { raise: true }); } },
    { name: "Spiral", note: "every bead spirals in to the weapon", run: async (C) => { const a = MKB(), S = tv(C, "spiral"), turns = tv(C, "turns"), n = C.n, h0 = hand(a), tip0 = weaponTip(a);
      sfx("Saint5", .32); sfx("Wind1", .14); flashActor(a, "#fff0c4", S).catch(() => {});
      C.lockAt = (j) => { const h = hand(a), tp = weaponTip(a), v = .15 + 1.25 * (j + .5) / n; return { x: lerp(h.x, tp.x, v), y: lerp(h.y, tp.y, v) }; };
      for (let j = 0; j < n; j++) { const i = C.rel[j], an0 = i * Math.PI * 2 / C.lim + C.rt / C.G.per * Math.PI * 2, end = C.lockAt(j), G = C.G, rgb = mkRGB(C.kinds[i]);
        addP("hit", { x: G.cx, y: G.cy, life: S, draw: (c, p) => { const at = (u) => { const e = EASE.sine(u), an = an0 + u * turns * Math.PI * 2, rr = 1 - e;
            return { x: lerp(G.cx, end.x, e) + Math.cos(an) * G.rx * rr, y: lerp(G.cy, end.y, e) + Math.sin(an) * G.ry * rr }; };
          const u = Math.min(1, p.t / S); for (let k = 1; k <= 4; k++) { const z = at(Math.max(0, u - k * .025)); glow(c, z.x, z.y, G.br * (1.4 - k * .22), rgb, .3 * (1 - k / 5)); }
          const q = at(u); mkBead(c, q.x, q.y, G.br, rgb, 1); } }); }
      await wait(S); } },
    { name: "Lock", gate: true, note: "the beads lock onto the weapon as a glowing string, a soft white flash", run: async (C) => { const a = MKB(), Lk = tv(C, "lock"), Lg = tv(C, "linger"), n = C.n;
      markGate(); sfx("Up3", .32); flash("#fffaf0", .22, 20, 180).catch(() => {}); edgeGlint(a, { ms: 320, rgb: MK_CORE }); twinkles(weaponTip(a), { n: nP(C, 6), r: 34 * a.s, rgb: MK_CORE });
      // the string of beads on the weapon (follows the weapon), a faint glow along it; it stays for the scene in the game
      addP("hit", { x: OX(a), y: OY(a), life: Lg, draw: (c, p) => { const tm = p.t, pop = tm < 220 ? 1 + .4 * (1 - tm / 220) : 1, al = tm > Lg - 600 ? Math.max(0, (Lg - tm) / 600) : 1, h = hand(a), tp = weaponTip(a);
        c.strokeStyle = `rgba(${MK_CORE},${.35 * al})`; c.lineWidth = 1.4 * a.s; c.beginPath(); c.moveTo(lerp(h.x, tp.x, .1), lerp(h.y, tp.y, .1)); c.lineTo(lerp(h.x, tp.x, 1.42), lerp(h.y, tp.y, 1.42)); c.stroke();
        for (let j = 0; j < n; j++) { const q = C.lockAt(j); mkBead(c, q.x, q.y, C.G.br * .8 * pop, mkRGB(C.kinds[C.rel[j]]), al * (tm < 220 ? 1 : .85)); } glow(c, tp.x, tp.y, 14 * a.s, MK_WHITE, .4 * al); } });
      await wait(Lk); lean(a, 0, 220).catch(() => {}); liftTo(a, 0, 220).catch(() => {}); await wait(200); } },
    { name: "Free attack", note: "from where she stands: a melee swing throws a crescent of bead-light, a bow looses a bead-trailing arrow", run: async (C) => {
      const atk = MK_GV ? MK_GV.atk !== false && MK_GV.atk !== 0 : tv(C, "atk") === 1; if (!atk) { await wait(tv(C, "hold")); return; }
      const a = MKB(), t = (TF_PAGE ? ORC : moveTarget(0)) || ORC, wi = MK_GV && MK_GV.wpn != null ? Math.max(0, MK_WPN.findIndex((x) => x.toLowerCase().startsWith(String(MK_GV.wpn).toLowerCase()))) : tv(C, "wpn");
      const bow = wi === 3, w = bow ? BB_RANGED[0] : BB_MELEE[wi] || BB_MELEE[0], r = moveCheck(t, () => ({ hit: tv(C, "res") !== 2, crit: tv(C, "res") === 1 })), Wv = tv(C, "wave");
      const c0 = center(t), to = r.hit ? c0 : { x: c0.x + face(a) * wid(t) * .9, y: c0.y - hgt(t) * .4 };
      const trail = (x0, y0, x1, y1) => { if (rnd(0, 1) < .55 * dens(C)) addP("hit", { x: x1, y: y1, vy: rnd(-.03, .03), life: rnd(260, 420), draw: (c, p, u) => mkBead(c, p.x, p.y, 3.2 * a.s * (1 - u * .5), MK_CORE, .8 * (1 - u)) }); };
      if (bow) { await lean(a, -6 * a.baseFlip, 180); sfx(w.shot, .4); sfx("Saint3", .15); await fly(hand(a), to, { ms: Wv * .8, arc: 14, ease: EASE.lin, draw: SHAPE.arrow(58, MK_CORE), trail }); }
      else { await lean(a, -14 * a.baseFlip, 120); sfx(w.swing, .4); sfx("Wind1", .25); lean(a, 18 * a.baseFlip, 80).catch(() => {});
        slashSheet({ x: OX(a) + face(a) * wid(a) * .5, y: OY(a) - hgt(a) * .55 }, -.5 * face(a), { L: hgt(a) * .6, w: 22 * a.s, rgb: MK_CORE, ms: 260 }); await wait(70);
        const R0 = 34 * a.s, from = { x: OX(a) + face(a) * wid(a) * .7, y: OY(a) - hgt(a) * .55 };
        await fly(from, to, { ms: Wv, ease: EASE.lin, trail, draw: (c) => { c.lineCap = "round"; c.strokeStyle = `rgba(${MK_CORE},.55)`; c.lineWidth = 12 * a.s; c.beginPath(); c.arc(-R0 * .6, 0, R0, -1.05, 1.05); c.stroke();
          c.strokeStyle = `rgba(${MK_WHITE},.95)`; c.lineWidth = 4 * a.s; c.beginPath(); c.arc(-R0 * .6, 0, R0, -1, 1); c.stroke();
          for (let k = 0; k < 5; k++) { const an = -.9 + k * .45; mkBead(c, -R0 * .6 + Math.cos(an) * R0, Math.sin(an) * R0, 3.6 * a.s, MK_CORE, 1); } } }); }
      bbLand(t, r, w, tv(C, "dmg"));
      if (r.hit) { ring(c0, { rgb: MK_CORE, r0: 8, r1: 70 * t.s, ms: 380, sy: 1, w: 3.5, layer: "hit" }); shards("hit", c0, MK_CORE, nP(C, 10), .45); sfx("Saint3", .2); await hitstop(50); } else mkMotes(C, to, MK_CORE, 8, t.s);
      await wait(260); lean(a, 0, 160).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });
