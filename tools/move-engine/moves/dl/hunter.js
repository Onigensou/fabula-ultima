// ═════════ Hunter (Low Fantasy Atlas) — the trap family (shared set beat + 13 trap triggers), Lock-On, Track. Loads after head.js.
// HOST-NEUTRAL (move-engine). Zarg casts. Palette: earthy hunter kit — tanned leather, hemp rope, worn steel, grey camp smoke,
// with one amber lamp on the trap device. Each trap's own colour (venom green, bolt blue, moth gold…) shows only in its trigger.
// Family opening = hn_set, built on the approved Siren Trap toss (anim-studio party-shots/zarg-siren-trap: Zarg steps out 46 px and
// lobs the same small brown device on a 140 px arc). Here one device lands at the front of EACH chosen target and its amber lamp
// lights once (armed). Then each trap plays its trigger on the targets that lost the contest; a target that won hops back and its
// device fizzles out with a puff. Tripwire and Siren are shipped (their trigger halves are not on this page).
// No text, no cut-ins: numbers and status icons are the game's own (gameNum, statusBeat). No blinking: the lamp lights once.
const HN_LEATHER = "122,86,52", HN_ROPE = "205,178,124", HN_STEEL = "206,214,226", HN_SMOKE = "150,140,152", HN_AMBER = "255,176,64", HN_WHITE = "255,248,232";
const HN_BOLT = "150,200,255", HN_VENOM = "120,190,70", HN_GOLD = "255,226,150", HN_GOO = "236,160,40", HN_RED = "235,58,46";
const HN_RES = ["Caught (lost the contest)", "Escaped (won the contest)"];
const HN_TP = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const hnU = (a) => hgt(a) / 170;
const hnBody = (t, f = .55) => ({ x: OX(t), y: OY(t) - (t.lift || 0) - hgt(t) * f });
const hnBack = (t) => -face(t);   // the direction away from the party (a target steps back this way)
// the chosen targets: page = the Targets slider; game = TF_GAME.foes (all chosen targets) else TARGETS
const hnList = (C) => (TF_PAGE ? foeList().slice(0, Math.max(1, tv(C, "n") || 1)) : tfFoes());
// lost the contest? page = per-target Result; game = TF_GAME.caught (contest_lost_targets); no list = all caught
const hnCaught = (C, t, i) => { if (TF_PAGE) return tv(C, "r" + (i + 1)) === 0; const L = TF_GAME && TF_GAME.caught; return L ? L.includes(t) : true; };
// flying? page = the "Flying targets" option (all targets); game = TF_GAME.flying (list of flying targets)
const hnFlying = (C, t) => (TF_PAGE ? tv(C, "fly") === 1 : !!(TF_GAME && TF_GAME.flying && TF_GAME.flying.includes(t)));
// page number for a damaging trap (the game prints its own)
const hnDmg = (C, t, el = "physical", k = 1) => { hitReact(t, k > 1 ? "strong" : "normal"); gameNum(t, tv(C, "dmg"), { element: el }); };
const hnFx = (p) => p && p.catch && p.catch(() => {});

// ── an exported pixelfx with a CSS filter (recolour); only the layers the clip has
function hnPx(key, pt, a, k = 1, { rate = 1, filter = "" } = {}) { const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const o = { pt, scale: hgt(a) * k / (c.h * .55), rate, filter }, L = [];
  if (M.clips["px_" + key + "_back"]) L.push(clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }));
  L.push(clip("px_" + key + "_front", pt, { ...o, z: 3990 }));
  if (M.clips["px_" + key + "_light"]) L.push(clip("px_" + key + "_light", pt, { ...o, z: 3991, blend: "plus-lighter" }));
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }
// soft smoke / powder / mist puffs (drawn, not additive, so they read as matter)
function hnPuffs(x, y, { n = 10, r = 26, rgb = HN_SMOKE, life = 900, sx = 40, sy = 16, vx = 0, rise = .03, layer = "hit", a = .55, grow = .6 } = {}) {
  for (let i = 0; i < n; i++) addP(layer, { x: x + rnd(-sx, sx), y: y + rnd(-sy, sy), vx: vx + rnd(-.04, .04), vy: -rnd(rise * .3, rise), drag: .985, life: life * rnd(.75, 1.2), r: r * rnd(.7, 1.3), comp: "source-over",
    draw: (c, p, u) => { const g = Math.min(1, u * 5), f = u > .55 ? 1 - (u - .55) / .45 : 1; glow(c, p.x, p.y, p.r * (.6 + .4 * g + grow * u), rgb, a * g * f); } }); }
function hnRR(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }

// ───────── the trap device (Siren's approved box: 32 × 22, #6d5a3d with a #2a1a0e edge) + a leather strap, two rivets, a lid, an amber lamp
function hnDevice(c, m) { if (m.a <= 0) return; const u = m.u;
  if (m.ro) return hnRoDevice(c, m);
  c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = Math.min(1, m.a); c.translate(m.x, m.y); c.scale(u, u);
  if (m.landed) { c.fillStyle = "rgba(0,0,0,.3)"; c.beginPath(); c.ellipse(1, 4, 20, 5, 0, 0, 7); c.fill(); }
  c.fillStyle = "#6d5a3d"; c.strokeStyle = "#2a1a0e"; c.lineWidth = 2; hnRR(c, -15, -18, 32, 22, 4); c.fill(); c.stroke();
  c.fillStyle = "#4a3422"; c.fillRect(-14, -10, 30, 5); c.fillStyle = "#c9ced6"; c.fillRect(-11, -9, 3, 3); c.fillRect(10, -9, 3, 3);
  c.save(); c.translate(-15, -18); c.rotate(-(m.open || 0) * 1.2); c.fillStyle = "#7d6846"; hnRR(c, 0, -4, 32, 5, 2); c.fill(); c.stroke(); c.restore();
  const L = Math.max(0, m.lamp || 0); c.fillStyle = L > 0 ? `rgb(255,${Math.round(140 + 90 * Math.min(1, L))},70)` : "#5a3d1c"; c.beginPath(); c.arc(1, -21, 3, 0, 7); c.fill(); c.restore();
  if (L > 0) { c.save(); c.globalCompositeOperation = "lighter"; glow(c, m.x + u, m.y - 21 * u, 15 * u * (.5 + .5 * L), HN_AMBER, Math.min(1, .7 * L) * Math.min(1, m.a)); c.restore(); } }
// ───────── the Ragnarok Online placed-trap sprite (hn_set, round 2): sprite\이팩트\*트랩.spr, 26 × 20 native, index 0 keyed out
// (no magenta left). Feet = native row 19 (bottom centre). Page: anim/img/hunter/trap_<k>.png. Game: TF_GAME.trapArt (a URL) else the
// Forge copy (RO library webm/ro_trap_<k>.webm is the same art held still; the game can use a png upload of sprites/traps/ro_trap_<k>.png).
const HN_RO_TRAPS = ["basic", "teal", "buff", "magenta", "darkblue"], HN_RO_W = 26, HN_RO_H = 20, HN_RO_FOOT = 19;
const HN_RO_IMG = {};
function hnRoImg(k) { if (HN_RO_IMG[k]) return HN_RO_IMG[k];
  const src = TF_PAGE ? M.sprites["hunter_trap_" + k] : ((TF_GAME && TF_GAME.trapArt) || "https://assets.forge-vtt.com/610d918102e7ac281373ffcb/Animation/Ragnarok%20Online/ro_trap_" + k + ".png");
  const im = new Image(); im.src = src; HN_RO_IMG[k] = im; return im; }
// hn_set only: which RO sprite, its size (× native px per in-game unit) and pixel scaling; other moves keep the drawn box (C.roTrap unset)
async function hnRoPick(C) { const k = HN_RO_TRAPS[tv(C, "trap") || 0] || "basic", im = hnRoImg(k); try { await im.decode(); } catch (e) {}
  C.roTrap = { im, k: tv(C, "trapsz") / 100, crisp: tv(C, "smooth") === 0, glow: tv(C, "glow") / 100 }; }
function hnRoDevice(c, m) { const r = m.ro, s = m.u * r.k, w = HN_RO_W * s, h = HN_RO_H * s, top = -HN_RO_FOOT * s;
  c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = Math.min(1, m.a); c.translate(m.x, m.y);
  if (m.landed) { c.fillStyle = "rgba(0,0,0,.28)"; c.beginPath(); c.ellipse(0, -1 * s, w * .44, 3.2 * s, 0, 0, 7); c.fill(); }
  c.imageSmoothingEnabled = !r.crisp; if (r.im.complete && r.im.naturalWidth) c.drawImage(r.im, -w / 2, top, w, h); c.restore();
  const L = Math.max(0, m.lamp || 0);   // armed: the red X on the lid glows once
  if (L > 0) { c.save(); c.globalCompositeOperation = "lighter"; glow(c, m.x, m.y + top + 6 * s, 9 * s * (.5 + .5 * L), HN_AMBER, Math.min(1, .65 * r.glow * L) * Math.min(1, m.a)); c.restore(); } }
// one device lobbed from Zarg's hand to the front of a target (Siren's arc: ease in-out, sin bump of `arc` px), then sitting there
function hnMarker(C, a, t, delay) { const u = hnU(t), from = hand(a), fp = feet(t), to = { x: fp.x + face(t) * wid(t) * .42, y: fp.y + 8 * u };
  const fl = tv(C, "toss"), arc = tv(C, "arc") * hnU(a), m = { t, x: from.x, y: from.y, u, a: 1, lamp: 0, open: 0, landed: false, dead: false, hide: true, ro: C.roTrap || null };
  addP("hit", { x: 0, y: 0, life: 600000, comp: "source-over", update: (p) => { if (m.dead) { p.dead = true; return; } if (m.landed) return; const e = p.t - delay; if (e < 0) return; m.hide = false;
      const k = Math.min(1, e / fl), q = EASE.quad(k); m.x = lerp(from.x, to.x, q); m.y = lerp(from.y, to.y, q) - Math.sin(q * Math.PI) * arc;
      if (k >= 1) { m.landed = true; m.x = to.x; m.y = to.y; dustBurst(to, { n: 4, s: u * .5 }); sfx("SE_footstamp2", .22); } },
    draw: (c) => { if (!m.hide) hnDevice(c, m); } });
  m.arm = (ms) => tween(ms, EASE.outBack, (v) => { m.lamp = v; });
  m.fade = (ms = 220) => { const a0 = m.a; return hnFx(tween(ms, EASE.out, (v) => { m.a = a0 * (1 - v); })); };
  m.pop = () => { m.open = 1; };
  m.kill = () => { m.dead = true; };
  return m; }

// ── the shared set beat. Zarg steps out (DashA), crouches (not in the Throw variant), lobs one device per target; they land.
async function hnSetBeat(C) { const a = WA(), u = hnU(a), thr = tv(C, "var") === 1; C.L = hnList(C); C.R = C.L.map((t, i) => hnCaught(C, t, i)); C.gated = false;
  if (TF_PAGE && C.cfg.fly !== undefined && tv(C, "fly") === 1) C.L.forEach((t) => { t.lift = 70 * hnU(t); setPos(t, t.dx, t.dy); });
  sfx("DashA", .4); dustBurst(feet(a), { n: nP(C, 5), s: a.s * .6 });
  await moveActor(a, OX(a) + face(a) * 46 * u, OY(a), tv(C, "step"), EASE.out);
  if (!thr) { hnFx(squash(a, 1.05, .9, 90)); await wait(90); }
  hnFx(lean(a, 9 * a.baseFlip, 110)); hnFx(squash(a, 1, 1, 160)); sfx("wswing", .35);
  const st = tv(C, "stagger"); C.M = C.L.map((t, i) => hnMarker(C, a, t, i * st));
  await wait(tv(C, "toss") + st * (C.L.length - 1)); hnFx(lean(a, 0, 160)); }
// ── armed: every lamp lights once (one swell, no blinking), a soft click. Zarg goes back while the traps spring.
async function hnArmBeat(C) { sfx("Switch1", .3); C.M.forEach((m) => { hnFx(m.arm(tv(C, "arm"))); ring({ x: m.x, y: m.y }, { rgb: HN_AMBER, r0: 4, r1: 34 * m.u, ms: 360, w: 3 }); });
  await wait(tv(C, "arm")); C.home = backHome(WA(), { quiet: true }).catch(() => {}); }
// ── the small escape cue: the winner hops back, its device sputters out with a puff
async function hnEscape(C, m) { const t = m.t, u = hnU(t);
  sfx("Evasion1", .3); m.lamp = .4; m.fade(260); hnPuffs(m.x, m.y - 8 * u, { n: nP(C, 5), r: 12 * u, rgb: "170,160,150", life: 520, sx: 6 * u, sy: 3 * u, rise: .05, a: .5 });
  sparks({ x: m.x, y: m.y - 20 * u }, nP(C, 3), HN_AMBER, .35);
  await moveActor(t, OX(t) + hnBack(t) * tv(C, "hopx") * u, OY(t), 200, EASE.out, { hop: 16 * u }); await wait(110); await goHome(t, 260); }
// the trigger beat: losers get the trap (fn), winners the escape cue; staggered per target. ◆ = the first loser's effect (or, if all
// escaped, the first escape: that is where the contest result shows)
const hnTrigger = (note, fn) => ({ name: "Trigger", gate: true, note, run: async (C) => { const any = C.R.some(Boolean), ps = [];
  C.hit = () => { if (!C.gated) { C.gated = true; markGate(); } };
  for (let i = 0; i < C.L.length; i++) { if (i) await wait(tv(C, "gap")); const m = C.M[i];
    if (C.R[i]) ps.push(fn(C, m, i)); else { if (!any) C.hit(); ps.push(hnEscape(C, m)); } }
  await Promise.all(ps); } });
const hnEnd = () => ({ name: "Clear", note: "what's left of the devices goes; Zarg is back in place", run: async (C) => { C.M.forEach((m) => m.fade(200)); await (C.home || wait(0)); await wait(tv(C, "hold")); C.M.forEach((m) => m.kill()); } });
const HN_SET_TUNE = () => [T("n", "Targets", 2, 1, 3, 1), TO("r1", "Target 1 result", HN_RES, 0), TO("r2", "Target 2 result", HN_RES, 1), TO("r3", "Target 3 result", HN_RES, 0),
  TO("var", "Set (shared beat)", ["Conflict start (crouch)", "Throw Trap (Master Trapper, no crouch)"], 0),
  T("step", "Step out (ms)", 220, 120, 500, 10), T("toss", "Toss flight (ms)", 560, 350, 900, 10), T("arc", "Toss arc height (px)", 140, 60, 240, 5), T("stagger", "Stagger between devices (ms)", 60, 0, 200, 10),
  T("arm", "Lamp lights (ms)", 200, 80, 600, 10), T("hopx", "Escape hop back (px)", 34, 10, 80, 2), T("gap", "Trigger stagger between targets (ms)", 80, 0, 300, 10)];
const HN_SET_BEATS = (setNote) => [{ name: "Set", note: setNote || "shared set beat: Zarg steps out, crouches, lobs one device to the front of each target", run: hnSetBeat },
  { name: "Armed", note: "each device's amber lamp lights once (one swell, no blinking); Zarg starts back", run: hnArmBeat }];
// one trap = the shared set + its trigger + clear
function hnTrap(key, o) { def(key, { who: "zarg", boss: "hun", foes: 3, name: o.name, icon: o.icon, tag: o.tag, intro: o.intro,
  rules: o.rules || "The ◆ beat is the first caught target's trigger: that is where the game applies the trap's effect to the contest losers. Escaped targets only get the hop back; if every target escaped, the ◆ is the first escape.",
  tune: [...HN_SET_TUNE(), ...(o.tune || []), T("hold", "Hold after (ms)", 260, 100, 1000, 20), HN_TP()],
  beats: [...HN_SET_BEATS(), hnTrigger(o.note, o.fn), hnEnd()] }); }

// ───────── hn_set: the shared set beat on its own (every trap opens with it)
def("hn_set", { who: "zarg", boss: "hun", foes: 3, name: "Set Trap · set beat", icon: "ic_set-trap", tag: "Passive · at conflict start, set one known trap on up to three enemies (IP = trap SL, 5 MP per target); opposed DEX + INS",
  intro: "Zarg steps out, crouches and lobs a trap (the Ragnarok Online Hunter's placed-trap sprite, on the approved Siren Trap toss) to the front of every chosen enemy. Each trap lands with a puff of dust and its amber lamp lights once: armed. A target that wins the contest hops back and its trap sputters out; on a caught target the trap's own trigger plays from it (see each trap).",
  rules: "The ◆ beat is the lamps lighting: the contest (Contest HUD) runs there. After it, escaped targets hop back and their device fizzles; caught targets keep their lit device here (each trap move shows its trigger). The Throw Trap variant (Master Trapper) is the same lob with no crouch.",
  tune: [TO("trap", "Trap sprite (RO)", ["Basic (default)", "Teal", "Buff", "Magenta", "Dark blue"], 0), T("trapsz", "Trap size (% of native RO pixels per in-game unit)", 180, 100, 300, 10),
    TO("smooth", "Pixel scaling", ["Crisp (nearest)", "Smooth"], 0), T("glow", "Armed glow on the trap (%)", 60, 0, 150, 5), ...HN_SET_TUNE().filter((x) => x.k !== "gap"), T("hold", "Hold after (ms)", 500, 100, 1200, 20), HN_TP()],
  beats: [{ ...HN_SET_BEATS()[0], note: "Zarg steps out, crouches, lobs one RO trap to the front of each target", run: async (C) => { await hnRoPick(C); await hnSetBeat(C); } }, { ...HN_SET_BEATS()[1], gate: true, run: async (C) => { markGate(); await hnArmBeat(C); } },
    { name: "Escapes", note: "winners hop back and their device sputters out; losers' devices stay lit (the trap's trigger plays there)", run: async (C) => { const ps = [];
      for (let i = 0; i < C.L.length; i++) if (!C.R[i]) { ps.push(hnEscape(C, C.M[i])); await wait(80); } await Promise.all(ps); } },
    { name: "Clear", note: "devices go, Zarg is back", run: async (C) => { await (C.home || wait(0)); await wait(tv(C, "hold")); C.M.forEach((m) => m.fade(220)); await wait(240); C.M.forEach((m) => m.kill()); } }] });

// ───────── Smoke bomb Trap: −2 Accuracy until the end of the target's next turn
hnTrap("hn_smoke", { name: "Smoke bomb Trap", icon: "ic_smoke-bomb-trap", tag: "Trap · tier 1 · caught targets: −2 Accuracy until the end of their next turn",
  intro: "The box pops with a dull thump and a thick grey-violet smoke cloud billows up round the target. It rocks back and forth inside the cloud; the smoke thins to a low haze clinging round its feet.",
  tune: [T("cloud", "Cloud stays (ms)", 700, 300, 1400, 20), T("size", "Cloud size (%)", 100, 60, 170, 5)],
  note: "the box pops, a grey-violet cloud engulfs the caught target, it rocks; a low haze stays at its feet",
  fn: async (C, m) => { const t = m.t, u = hnU(t), k = tv(C, "size") / 100; sfx("Blow1", .4); sfx("SmokeBomb", .45); m.pop(); m.fade(180);
    ring({ x: m.x, y: m.y }, { rgb: "205,195,215", r0: 6, r1: 70 * u * k, ms: 380, w: 4 });
    hnPuffs(m.x, m.y - 14 * u, { n: nP(C, 7), r: 26 * u * k, rgb: HN_SMOKE, life: 600, sx: 10 * u, sy: 6 * u, rise: .14, a: .6 });
    const h = hnPx("dark_smoke", feet(t), t, 1.05 * k, { rate: 1.5, filter: "saturate(.35) brightness(1.8)" }); tfStopAfter(h, tv(C, "cloud"), 320);
    await wait(130); C.hit(); statusBeat(t);
    hnPuffs(OX(t), OY(t) - (t.lift || 0) - hgt(t) * .45, { n: nP(C, 14), r: 40 * u * k, rgb: HN_SMOKE, life: tv(C, "cloud"), sx: wid(t) * .45, sy: hgt(t) * .25, rise: .015, a: .55 });
    hnFx(lean(t, 6, 170).then(() => lean(t, -5, 190)).then(() => lean(t, 0, 200)));
    await wait(tv(C, "cloud") * .55);
    hnPuffs(OX(t), OY(t) - 6 * u, { n: nP(C, 8), r: 30 * u, rgb: HN_SMOKE, life: 900, sx: wid(t) * .55, sy: 5 * u, rise: .004, a: .38, layer: "ground", grow: .3 });
    await wait(260); } });

// ───────── Snare Net Trap: lose one action; flying: grounded 1 round + HR + 10 physical
// the net: a rope mesh between a top edge (ty, half width wt) and a bottom edge (by, half width wb); weights on the bottom corners
function hnNetDraw(c, cx, ty, by, wt, wb, a, u) { if (a <= 0) return; c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = a; c.lineCap = "round";
  const N = 6, R = 5, P = (i, j) => { const f = j / R, hw = lerp(wt, wb, f) * (1 + Math.sin(f * Math.PI) * .12); return { x: cx + (i / N * 2 - 1) * hw, y: lerp(ty, by, f) + Math.cos((i / N * 2 - 1) * Math.PI / 2) * -6 * u * (1 - f) }; };
  for (const [col, lw] of [["rgba(60,40,20,.55)", 3.2], [`rgba(${HN_ROPE},.95)`, 1.7]]) { c.strokeStyle = col; c.lineWidth = lw * u;
    for (let i = 0; i <= N; i++) { c.beginPath(); for (let j = 0; j <= R; j++) { const q = P(i, j); c[j ? "lineTo" : "moveTo"](q.x, q.y); } c.stroke(); }
    for (let j = 0; j <= R; j++) { c.beginPath(); for (let i = 0; i <= N; i++) { const q = P(i, j); c[i ? "lineTo" : "moveTo"](q.x, q.y); } c.stroke(); } }
  c.fillStyle = "#3b3631"; for (const i of [0, N / 2, N]) { const q = P(i, R); c.beginPath(); c.arc(q.x, q.y + 3 * u, 3.6 * u, 0, 7); c.fill(); }
  c.restore(); }
hnTrap("hn_snare", { name: "Snare Net Trap", icon: "ic_snare-net-trap", tag: "Trap · tier 2 · caught targets lose one action; a flying target is grounded for 1 round and takes HR + 10 physical",
  intro: "The box springs a weighted rope net: it flies up over the target, drops over it and cinches tight while the target squirms. A flying target is yanked down to the floor with a thud and a ring of dust (and takes the damage).",
  tune: [TO("fly", "Flying targets (page)", ["No", "Yes"], 0), T("launch", "Net flies up (ms)", 200, 120, 500, 10), T("drop", "Net drops (ms)", 150, 80, 400, 10), T("cinch", "Net cinches (ms)", 170, 80, 500, 10), T("dmg", "Damage shown (flying, page)", 22, 1, 99, 1)],
  note: "a weighted net flies up, drops over the caught target and cinches; a flyer is yanked down with a thud",
  fn: async (C, m) => { const t = m.t, u = hnU(t), W = wid(t), n = { s: 0, d: 0, q: 0, a: 1 }, fly = (t.lift || 0) > 1 && hnFlying(C, t);
    sfx("Wind4", .4); m.pop(); m.fade(200);
    addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (n.dead) { p.dead = true; return; } const hy = OY(t) - (t.lift || 0) - hgt(t) * .95, fy = OY(t) - (t.lift || 0), cx = OX(t);
      if (n.d <= 0) { const s = EASE.out(n.s), bx = lerp(m.x, cx, s), byy = lerp(m.y - 10 * u, hy - 40 * u, s) - Math.sin(s * Math.PI) * 30 * u, hw = lerp(5 * u, W * .62, s), hh = lerp(5 * u, 26 * u, s);
        hnNetDraw(c, bx, byy - hh, byy + hh, hw, hw, n.a, u); return; }
      const d = EASE.in(n.d), q = EASE.outBack(n.q), ty = lerp(hy - 40 * u, hy - 6 * u, d), by = lerp(hy + 26 * u, fy + 2 * u, d);
      const wt = lerp(W * .62, W * .36, d) * (1 - .22 * q), wb = lerp(W * .62, W * .62, d) * (1 - .3 * q);
      hnNetDraw(c, cx, ty, by, wt, wb, n.a, u); } });
    await tween(tv(C, "launch"), EASE.lin, (v) => { n.s = v; }); await tween(tv(C, "drop"), EASE.lin, (v) => { n.d = v; });
    sfx("Twine", .45); C.hit(); dustBurst(feet(t), { n: nP(C, 5), s: u * .7 });
    await tween(tv(C, "cinch"), EASE.lin, (v) => { n.q = v; });
    if (fly) { await liftTo(t, 0, 200, EASE.in); sfx("Earth1", .45); shake(5, 180); ring(feet(t), { rgb: "200,180,150", r0: 10, r1: 90 * u, ms: 420, w: 5 }); dustBurst(feet(t), { n: nP(C, 12), s: u }); hnDmg(C, t); }
    else { statusBeat(t); await bbShiver(t, 320); }
    await wait(60); await tween(160, EASE.out, (v) => { n.a = 1 - v; }); n.dead = true; } });

// ───────── Blinding Powder Trap: Dazed + Slow
hnTrap("hn_blind", { name: "Blinding Powder Trap", icon: "ic_blinding-powder-trap", tag: "Trap · tier 2 · caught targets: Dazed and Slow",
  intro: "A jet of pale yellow powder shoots out of the box into the target's face and bursts into a cloud. Glittering motes hang round its head while it reels back, dazed, and slows down.",
  tune: [T("jet", "Powder jet (ms)", 240, 120, 500, 10), T("size", "Powder cloud size (%)", 100, 60, 170, 5)],
  note: "a powder jet into the face, a yellow puff, glitter motes; the target reels back (Dazed + Slow)",
  fn: async (C, m) => { const t = m.t, u = hnU(t), k = tv(C, "size") / 100, h = hnBody(t, .86); sfx("Pollen", .5); m.pop(); m.fade(220);
    for (let i = 0; i < nP(C, 10); i++) homing("hit", { x: m.x, y: m.y - 16 * u }, { x: h.x + rnd(-10, 10) * u, y: h.y + rnd(-8, 8) * u }, "250,232,150", { ms: tv(C, "jet"), arc: 30 * u, r: 3 * u });
    await wait(tv(C, "jet")); C.hit(); sfx("Paralyze1", .3);
    hnPuffs(h.x, h.y, { n: nP(C, 10), r: 26 * u * k, rgb: "246,226,150", life: 720, sx: 16 * u * k, sy: 10 * u * k, rise: .02, a: .55 });
    twinkles(h, { n: nP(C, 8), r: 42 * u * k, rgb: "255,232,140" }); statusBeat(t); bbStars(t, 900);
    ring(feet(t), { rgb: "176,132,255", r0: 90 * u, r1: 24 * u, ms: 700, w: 5 });
    hnFx(lean(t, -9 * t.baseFlip, 160).then(() => lean(t, 0, 380))); hnFx(slide(t, hnBack(t) * 14 * u, 180).then(() => slide(t, 0, 340)));
    await wait(620); } });

// ───────── Mocking Trap: Enraged
// the jack-in-the-box head on its spring: e = how far out (0..1), x offset = sway
function hnJack(c, x0, y0, e, sway, u, a) { if (e <= 0 || a <= 0) return; c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = a;
  const H = 44 * u * e, hx = x0 + sway, hy = y0 - H; c.strokeStyle = "#9aa2ae"; c.lineWidth = 2.2 * u; c.beginPath(); c.moveTo(x0, y0);
  for (let i = 1; i <= 8; i++) { const f = i / 8; c.lineTo(lerp(x0, hx, f) + (i % 2 ? 6 : -6) * u, y0 - H * f); } c.stroke();
  c.translate(hx, hy - 9 * u); c.rotate(sway / (60 * u));
  c.fillStyle = "#c0392b"; c.beginPath(); c.moveTo(-9 * u, -8 * u); c.lineTo(0, -24 * u); c.lineTo(9 * u, -8 * u); c.closePath(); c.fill();
  c.fillStyle = "#f2c94c"; c.beginPath(); c.arc(0, -24 * u, 3 * u, 0, 7); c.fill();
  c.fillStyle = "#f1dcbc"; c.strokeStyle = "#3a2414"; c.lineWidth = 1.6 * u; c.beginPath(); c.arc(0, 0, 11 * u, 0, 7); c.fill(); c.stroke();
  c.fillStyle = "#2a1a0e"; c.fillRect(-5 * u, -4 * u, 2.4 * u, 3 * u); c.fillRect(3 * u, -4 * u, 2.4 * u, 3 * u);
  c.beginPath(); c.arc(0, 2 * u, 6 * u, .15 * Math.PI, .85 * Math.PI); c.stroke(); c.fillStyle = "#d33"; c.beginPath(); c.arc(0, 0, 2.4 * u, 0, 7); c.fill(); c.restore(); }
hnTrap("hn_mocking", { name: "Mocking Trap", icon: "ic_mocking-trap", tag: "Trap · tier 2 · caught targets: Enraged",
  intro: "The lid flips and a grinning jack-in-the-box head springs out on a coil, bobbing side to side right in front of the target. The target stomps and flushes red with anger, then the toy folds back into its box.",
  tune: [T("bob", "Toy bobs (ms)", 620, 300, 1200, 20)],
  note: "a jack-in-the-box springs out and bobs; the target stomps and flushes red (Enraged); the toy folds away",
  fn: async (C, m) => { const t = m.t, u = hnU(t), j = { e: 0, s: 0, a: 1 }; sfx("jump1", .4); m.pop();
    addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (j.dead) { p.dead = true; return; } hnJack(c, m.x + u, m.y - 20 * u, j.e, j.s, u, j.a); } });
    await tween(160, EASE.outBack, (v) => { j.e = v; }); sfx("Laugh", .3);
    const bob = tv(C, "bob"), b = tween(bob, EASE.lin, (v) => { j.s = Math.sin(v * Math.PI * 3) * 9 * u * (1 - v * .3); });
    await wait(bob * .4); C.hit(); sfx("Monster1", .35); statusBeat(t); hnFx(flashActor(t, "#ff4a36", 460));
    hnFx(squash(t, 1.06, .92, 90).then(() => squash(t, 1, 1, 200))); dustBurst(feet(t), { n: nP(C, 7), s: u * .8 }); shake(3, 120);
    await b; await tween(150, EASE.in, (v) => { j.e = 1 - v; }); j.dead = true; m.open = 0; await wait(120); m.fade(180); } });

// ───────── Poison Dart Trap: HR + 10 poison + Poisoned
hnTrap("hn_dart", { name: "Poison Dart Trap", icon: "ic_poison-dart-trap", tag: "Trap · tier 3 · caught targets: HR + 10 poison and Poisoned",
  intro: "A click, then a thin dart shoots out of the box into the target's side. Green venom splashes from the hit and a few bubbles rise off it as the poison takes hold.",
  tune: [T("dart", "Dart flight (ms)", 130, 60, 300, 10), T("dmg", "Damage shown (page)", 21, 1, 99, 1)],
  note: "click, a dart streaks into the target's side, green splash, the poison number, bubbles (Poisoned)",
  fn: async (C, m) => { const t = m.t, u = hnU(t), q = { x: OX(t) + face(t) * wid(t) * .18, y: OY(t) - (t.lift || 0) - hgt(t) * .42 }; sfx("Switch2", .35); m.pop(); await wait(90);
    sfx("crossbow", .4); await fly({ x: m.x, y: m.y - 18 * u }, q, { ms: tv(C, "dart"), draw: SHAPE.arrow(26 * u, HN_VENOM, "#d9dccf") }); m.fade(200);
    C.hit(); sfx("Poison", .4); const h = hnPx("mu_hit_poison", q, t, .45); tfStopAfter(h, 520, 120); clip("059_poison", center(t), { scale: t.s * .75 });
    hnFx(flashActor(t, "#9be07a", 320)); hnDmg(C, t, "poison"); statusBeat(t);
    for (let i = 0; i < nP(C, 6); i++) addP("hit", { x: q.x + rnd(-14, 14) * u, y: q.y + rnd(-10, 10) * u, vy: -rnd(.03, .07), life: rnd(600, 950), r: rnd(3, 6) * u,
      draw: (c, p, v) => { c.strokeStyle = `rgba(${HN_VENOM},${.9 * (1 - v)})`; c.lineWidth = 1.8; c.beginPath(); c.arc(p.x, p.y, p.r * (.7 + v * .5), 0, 7); c.stroke(); } });
    await wait(620); } });

// ───────── Snap Out Trap: HR + 10 bolt + −2 Accuracy until the end of the target's next turn
// a jagged arc from a to b (points fixed once, so it does not flicker), white core + blue glow, fades
function hnArc(a, b, { ms = 300, w = 4, rgb = HN_BOLT, segs = 9, jit = 18 } = {}) { const pts = [a]; for (let i = 1; i < segs; i++) { const f = i / segs; pts.push({ x: lerp(a.x, b.x, f) + rnd(-jit, jit), y: lerp(a.y, b.y, f) + rnd(-jit, jit) * .4 }); } pts.push(b);
  addP("hit", { x: 0, y: 0, life: ms, draw: (c, p, u) => { const al = u < .15 ? u / .15 : 1 - (u - .15) / .85, path = () => { c.beginPath(); pts.forEach((q, i) => c[i ? "lineTo" : "moveTo"](q.x, q.y)); };
    c.lineJoin = "round"; c.strokeStyle = `rgba(${rgb},${.45 * al})`; c.lineWidth = w * 3; path(); c.stroke(); c.strokeStyle = `rgba(255,255,255,${al})`; c.lineWidth = w; path(); c.stroke(); } }); }
hnTrap("hn_snap", { name: "Snap Out Trap", icon: "ic_snap-out-trap", tag: "Trap · tier 3 · caught targets: HR + 10 bolt and −2 Accuracy until the end of their next turn",
  intro: "The box sparks, then a jagged blue-white arc snaps up out of it into the target. The target goes stiff and shudders while a few small crackles run over it.",
  tune: [T("spark", "Sparks before the arc (ms)", 170, 60, 400, 10), T("dmg", "Damage shown (page)", 21, 1, 99, 1)],
  note: "the box sparks, a jagged arc snaps into the target, the bolt number; it stiffens and shudders (−2 Accuracy)",
  fn: async (C, m) => { const t = m.t, u = hnU(t), top = { x: m.x + u, y: m.y - 22 * u }; sfx("Paralyze1", .25); m.pop(); sparks(top, nP(C, 7), HN_BOLT, .5); m.lamp = 1.4;
    await wait(tv(C, "spark")); const b = hnBody(t, .5); sfx("Thunder1", .45); hnArc(top, b, { w: 3.5 * u, jit: 18 * u }); hnArc(top, hnBody(t, .7), { ms: 220, w: 2 * u, jit: 12 * u }); m.fade(200);
    C.hit(); clip("005_hit_thunder", b, { scale: t.s * .75 }); hnFx(flashActor(t, "#cfe6ff", 320)); hnDmg(C, t, "bolt"); statusBeat(t);
    await squash(t, .96, 1.05, 80); hnFx(squash(t, 1, 1, 200));
    for (let i = 0; i < 3; i++) setTimeout(() => { const q = hnBody(t, rnd(.25, .8)); hnArc({ x: q.x + rnd(-16, 16) * u, y: q.y }, { x: q.x + rnd(-16, 16) * u, y: q.y + rnd(-14, 14) * u }, { ms: 150, w: 1.6 * u, segs: 4, jit: 6 * u }); }, 90 + i * 140);
    await bbShiver(t, 460); await wait(160); } });

// ───────── Sting Thing Trap: HR + 15, physical / bolt / poison (Hunter's choice)
const HN_STING = ["Physical", "Bolt", "Poison"], HN_STING_EL = ["physical", "bolt", "poison"], HN_STING_RGB = [HN_STEEL, HN_BOLT, HN_VENOM];
const hnStingType = (C) => { const v = TF_GAME && TF_GAME.variant, i = typeof v === "string" ? HN_STING_EL.indexOf(v) : -1; return i >= 0 ? i : tv(C, "el"); };
hnTrap("hn_sting", { name: "Sting Thing Trap", icon: "ic_sting-thing-trap", tag: "Trap · tier 3 · caught targets: HR + 15 damage, physical, bolt or poison (chosen when set)",
  intro: "A ring of steel spikes punches up out of the floor round the target's feet and lifts it a few pixels; the spike tips glint in the chosen type's colour (steel, electric blue or venom green), then the spikes sink back down.",
  tune: [TO("el", "Damage type", HN_STING, 0), T("punch", "Spikes punch up (ms)", 120, 60, 300, 10), T("stay", "Spikes stay (ms)", 320, 100, 800, 20), T("size", "Spike height (%)", 100, 60, 160, 5), T("dmg", "Damage shown (page)", 26, 1, 99, 1)],
  note: "a spike ring punches up round the feet (tips glint in the type's colour), the target is lifted, the number; spikes sink",
  fn: async (C, m) => { const t = m.t, u = hnU(t), ti = hnStingType(C), rgb = HN_STING_RGB[ti], k = tv(C, "size") / 100, s = { h: 0 }, N = 10, rx = wid(t) * .55, ry = rx * .3;
    sfx("Slash4", .45); m.pop(); m.fade(160);
    const spike = (c, x, y, H, w) => { c.fillStyle = "#4b4f57"; c.beginPath(); c.moveTo(x - w, y); c.lineTo(x, y - H); c.lineTo(x + w, y); c.closePath(); c.fill();
      c.fillStyle = "#b9c1cd"; c.beginPath(); c.moveTo(x - w * .2, y); c.lineTo(x, y - H); c.lineTo(x + w * .55, y); c.closePath(); c.fill(); };
    for (const lay of ["ground", "hit"]) addP(lay, { x: 0, y: 0, life: 600000, comp: "source-over", draw: (c, p) => { if (s.dead) { p.dead = true; return; } if (s.h <= 0) return; const cx = OX(t), cy = OY(t);
      for (let i = 0; i < N; i++) { const an = i / N * Math.PI * 2 + .3, back = Math.sin(an) < 0; if ((lay === "ground") !== back) continue; const x = cx + Math.cos(an) * rx, y = cy + Math.sin(an) * ry, H = 34 * u * k * s.h * (.8 + .2 * Math.cos(i * 2.3));
        spike(c, x, y, H, 5 * u); if (s.g > 0) { c.globalCompositeOperation = "lighter"; glow(c, x, y - H, 9 * u, rgb, .9 * s.g); c.globalCompositeOperation = "source-over"; } } } });
    await tween(tv(C, "punch"), EASE.outBack, (v) => { s.h = v; s.g = v; });
    C.hit(); sfx("SE_BTL_HitBlowS", .45); hnDmg(C, t, HN_STING_EL[ti]); hnFx(liftTo(t, (t.lift || 0) + 9 * u, 90).then(() => liftTo(t, Math.max(0, (t.lift || 0) - 9 * u), 260)));
    sparks(hnBody(t, .1), nP(C, 9), rgb, .6); if (ti === 1) clip("005_hit_thunder", hnBody(t, .3), { scale: t.s * .55 }); if (ti === 2) clip("059_poison", hnBody(t, .3), { scale: t.s * .6 });
    await tween(tv(C, "stay"), EASE.lin, (v) => { s.g = 1 - v; }); await tween(220, EASE.in, (v) => { s.h = 1 - v; }); s.dead = true; } });

// ───────── Bear Trap: HR + 20 physical + Slow
// iron jaws seen from the side: two toothed quarter-arcs hinged at the base, open = lying flat outwards, closed = meeting over the leg
function hnJaws(c, x, y, R, close, a, u) { if (a <= 0) return; c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = a;
  c.fillStyle = "#2f3136"; c.beginPath(); c.ellipse(x, y, R * 1.15, R * .28, 0, 0, 7); c.fill();
  for (const sd of [-1, 1]) { const th = (1 - close) * 1.35 * sd; c.save(); c.translate(x + sd * R, y); c.rotate(th); c.translate(-(x + sd * R), -y);
    c.strokeStyle = "#45484f"; c.lineWidth = 5 * u; c.beginPath(); c.arc(x, y, R, sd < 0 ? Math.PI : -Math.PI / 2, sd < 0 ? -Math.PI / 2 : 0); c.stroke();
    c.strokeStyle = "#a7afba"; c.lineWidth = 1.5 * u; c.beginPath(); c.arc(x, y, R + 1.6 * u, sd < 0 ? Math.PI : -Math.PI / 2, sd < 0 ? -Math.PI / 2 : 0); c.stroke();
    c.fillStyle = "#d4d9e0"; for (let i = 1; i < 5; i++) { const an = (sd < 0 ? Math.PI : -Math.PI / 2) + i / 5 * Math.PI / 2, ox = x + Math.cos(an) * (R - 2 * u), oy = y + Math.sin(an) * (R - 2 * u), ix = x + Math.cos(an) * (R - 8 * u), iy = y + Math.sin(an) * (R - 8 * u), nx = -Math.sin(an) * 2.4 * u, ny = Math.cos(an) * 2.4 * u;
      c.beginPath(); c.moveTo(ox + nx, oy + ny); c.lineTo(ix, iy); c.lineTo(ox - nx, oy - ny); c.closePath(); c.fill(); }
    c.restore(); }
  c.fillStyle = "#6b5a44"; c.beginPath(); c.arc(x - R, y, 2.6 * u, 0, 7); c.arc(x + R, y, 2.6 * u, 0, 7); c.fill(); c.restore(); }
hnTrap("hn_bear", { name: "Bear Trap", icon: "ic_bear-trap", tag: "Trap · tier 4 · caught targets: HR + 20 physical and Slow",
  intro: "The box flips open into a set of iron jaws at the target's feet. They snap shut on its leg with a hard clamp and a jolt of the screen; the target buckles, slowed, and the jaws stay clamped on its foot for a beat before they fade.",
  tune: [T("snap", "Jaws snap shut (ms)", 90, 40, 250, 10), T("clamp", "Jaws stay clamped (ms)", 480, 200, 1000, 20), T("size", "Trap size (%)", 100, 70, 150, 5), T("dmg", "Damage shown (page)", 32, 1, 99, 1)],
  note: "iron jaws open at the feet and snap shut on the leg, screen nudge, the number; it buckles (Slow); the jaws stay a beat",
  fn: async (C, m) => { const t = m.t, u = hnU(t), j = { c: 0, a: 0 }, R = 26 * u * tv(C, "size") / 100, jx = lerp(m.x, OX(t), .55), jy = OY(t) + 2 * u; m.fade(120);
    addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (j.dead) { p.dead = true; return; } hnJaws(c, jx, jy, R, j.c, j.a, u); } });
    sfx("Switch2", .3); await tween(110, EASE.out, (v) => { j.a = v; }); await wait(60);
    await tween(tv(C, "snap"), EASE.in, (v) => { j.c = v; });
    C.hit(); sfx("Hammer", .5); sfx("SE_BTL_HitBlowS", .45); shake(6, 150); clip("001_hit_physical", { x: jx, y: jy - R * .7 }, { scale: t.s * .55 }); sparks({ x: jx, y: jy - R }, nP(C, 8), HN_STEEL, .55);
    hnDmg(C, t, "physical", 2); hnFx(squash(t, 1.04, .92, 100).then(() => squash(t, 1, 1, 300))); hnFx(lean(t, 7 * t.baseFlip, 120).then(() => lean(t, 0, 420)));
    statusBeat(t); ring(feet(t), { rgb: "176,132,255", r0: 90 * u, r1: 24 * u, ms: 700, w: 5 });
    await wait(tv(C, "clamp")); await tween(240, EASE.out, (v) => { j.a = 1 - v; }); j.dead = true; } });

// ───────── Moth Trap: HR + 15 light + −(Set Trap SL) Accuracy until the end of the target's next turn
// a moth: two pale wings flapping (wing span by |sin|), a warm glow
function hnMoth(c, x, y, s, ph, a) { c.save(); c.globalCompositeOperation = "lighter"; glow(c, x, y, 9 * s, HN_GOLD, .55 * a); c.globalCompositeOperation = "source-over"; c.globalAlpha = a;
  const f = .35 + .65 * Math.abs(Math.sin(ph)); c.fillStyle = "#fff1c8"; for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(x + sd * 4 * s * f, y - 1 * s, 4.2 * s * f, 3 * s, sd * .5, 0, 7); c.fill(); }
  c.fillStyle = "#8a6a3c"; c.fillRect(x - .8 * s, y - 3 * s, 1.6 * s, 6 * s); c.restore(); }
hnTrap("hn_moth", { name: "Moth Trap", icon: "ic_moth-trap", tag: "Trap · tier 4 · caught targets: HR + 15 light and −(Set Trap SL) Accuracy until the end of their next turn",
  intro: "The box opens like a lantern and a few glowing moths flutter up round the target. Then the whole thing flares in a searing white-gold flash that blooms round the target, and the moths scatter.",
  tune: [T("rise", "Moths flutter up (ms)", 460, 200, 900, 20), T("moths", "Moths", 5, 2, 9, 1), T("flare", "Flare size (%)", 100, 60, 170, 5), T("dmg", "Damage shown (page)", 27, 1, 99, 1)],
  note: "the lantern opens, moths flutter up, a white-gold flare on the target, the light number (−SL Accuracy), the moths scatter",
  fn: async (C, m) => { const t = m.t, u = hnU(t), k = tv(C, "flare") / 100, rise = tv(C, "rise"), st = { sc: 0, a: 1 }; sfx("Saint5", .3); m.pop(); hnFx(tween(rise, EASE.out, (v) => { m.lamp = 1 + v; }));
    for (let i = 0; i < tv(C, "moths"); i++) { const tx = rnd(-.45, .45), ty = rnd(.35, .95), ph0 = rnd(0, 6), sp = rnd(.7, 1.2), an = rnd(0, Math.PI * 2);
      addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (st.dead) { p.dead = true; return; } const e = EASE.out(Math.min(1, p.t / rise)), b = hnBody(t, ty);
        let x = lerp(m.x, OX(t) + tx * wid(t), e) + Math.sin(p.t / 120 * sp + ph0) * 7 * u, y = lerp(m.y - 20 * u, b.y, e) + Math.cos(p.t / 150 + ph0) * 5 * u;
        x += Math.cos(an) * st.sc * 120 * u; y += Math.sin(an) * st.sc * 80 * u - st.sc * 30 * u; hnMoth(c, x, y, 1.6 * u, p.t / 45 * sp + ph0, st.a); } }); }
    await wait(rise); const b = hnBody(t, .55); C.hit(); sfx("Flash1", .45); m.fade(150);
    bloom(b, 130 * u * k, "255,236,170", 480); bloom(b, 60 * u * k, "255,255,245", 300); flash("#fff3d6", .3, 30, 240).catch(() => {}); clip("097_light_one_2", b, { scale: t.s * .7 * k });
    hnFx(flashActor(t, "#fff2c2", 380)); hnDmg(C, t, "light"); statusBeat(t);
    await tween(520, EASE.out, (v) => { st.sc = v; st.a = 1 - v; }); st.dead = true; } });

// ───────── Fly Trap: lose one action + Slow; flying: grounded 2 rounds + HR + 10 physical
hnTrap("hn_fly", { name: "Fly Trap", icon: "ic_fly-trap", tag: "Trap · tier 4 · caught targets lose one action and are Slow; a flying target is grounded for 2 rounds and takes HR + 10 physical",
  intro: "Sticky amber goo sprays up out of the box and splatters over the target. It strains forward and the goo stretches into strands that pull it back; a flying target is dragged down by the strands and lands glued to the floor (and takes the damage).",
  tune: [TO("fly", "Flying targets (page)", ["No", "Yes"], 0), T("spray", "Goo spray (ms)", 220, 100, 500, 10), T("strain", "Target strains (ms)", 300, 150, 700, 10), T("dmg", "Damage shown (flying, page)", 22, 1, 99, 1)],
  note: "amber goo splatters the target, strands stretch as it strains and pull it back (Slow); a flyer is dragged down and glued",
  fn: async (C, m) => { const t = m.t, u = hnU(t), fly = (t.lift || 0) > 1 && hnFlying(C, t), g = { a: 0, dead: false }; sfx("Water1", .45); m.pop(); m.fade(200);
    for (let i = 0; i < nP(C, 9); i++) homing("hit", { x: m.x, y: m.y - 16 * u }, hnBody(t, rnd(.2, .8)), HN_GOO, { ms: tv(C, "spray"), arc: 26 * u, r: 3.4 * u });
    const blobs = Array.from({ length: 7 }, () => ({ fx: rnd(-.35, .35), fy: rnd(.15, .85), r: rnd(5, 10) })), strands = Array.from({ length: 4 }, (_, i) => ({ gx: (i / 3 - .5) * wid(t) * 1.1 + OX(t), fx: rnd(-.25, .25), fy: rnd(.2, .55) }));
    addP("hit", { x: 0, y: 0, life: 600000, comp: "source-over", draw: (c, p) => { if (g.dead) { p.dead = true; return; } if (g.a <= 0) return; c.globalAlpha = g.a; const gy = OY(t) + 2 * u;
      c.lineCap = "round"; for (const s of strands) { const b = hnBody(t, s.fy); const bx = b.x + s.fx * wid(t), sag = Math.max(0, 14 * u - Math.abs(bx - s.gx) * .1);
        c.strokeStyle = `rgba(${HN_GOO},.75)`; c.lineWidth = 2.6 * u; c.beginPath(); c.moveTo(s.gx, gy); c.quadraticCurveTo((s.gx + bx) / 2, (gy + b.y) / 2 + sag, bx, b.y); c.stroke();
        c.strokeStyle = "rgba(255,230,160,.6)"; c.lineWidth = .9 * u; c.stroke(); }
      for (const o of blobs) { const b = hnBody(t, o.fy), x = b.x + o.fx * wid(t); c.fillStyle = `rgba(${HN_GOO},.88)`; c.beginPath(); c.arc(x, b.y, o.r * u, 0, 7); c.fill(); c.fillStyle = "rgba(255,240,190,.8)"; c.beginPath(); c.arc(x - o.r * .3 * u, b.y - o.r * .35 * u, o.r * .3 * u, 0, 7); c.fill(); }
      c.fillStyle = `rgba(${HN_GOO},.6)`; c.beginPath(); c.ellipse(OX(t), gy, wid(t) * .6, 7 * u, 0, 0, 7); c.fill(); } });
    await wait(tv(C, "spray")); C.hit(); g.a = 1; sfx("Splash", .35); const h = hnPx("gm_splat", hnBody(t, .5), t, .6, { rate: 1.4, filter: "hue-rotate(22deg) saturate(.85) brightness(1.1)" }); tfStopAfter(h, 520, 200);
    statusBeat(t); ring(feet(t), { rgb: "176,132,255", r0: 90 * u, r1: 24 * u, ms: 700, w: 5 });
    if (fly) { await liftTo(t, 0, 280, EASE.in); sfx("Earth1", .45); shake(5, 160); dustBurst(feet(t), { n: nP(C, 10), s: u }); hnDmg(C, t); }
    const S = tv(C, "strain"); await slide(t, face(t) * 16 * u, S * .6, t.dy, EASE.out); sfx("Twine", .3); await slide(t, 0, S * .4, t.dy, EASE.outBack);
    await wait(240); await tween(260, EASE.out, (v) => { g.a = 1 - v; }); g.dead = true; } });

// ───────── Explosive Trap: HR + 25 fire
hnTrap("hn_explosive", { name: "Explosive Trap", icon: "ic_explosive-trap", tag: "Trap · tier 5 · caught targets: HR + 25 fire",
  intro: "The box's lamp swells hotter and hotter with three quickening clicks, then the trap blows up under the target in a fiery blast with a shockwave ring and a screen shake; scorch smoke drifts off the crater.",
  tune: [T("fuse", "Fuse (ms)", 360, 200, 900, 20), T("size", "Blast size (%)", 100, 60, 170, 5), T("dmg", "Damage shown (page)", 38, 1, 99, 1)],
  note: "the lamp swells (three quickening clicks, no blinking), a fiery blast under the target, shockwave, shake, the fire number, scorch smoke",
  fn: async (C, m) => { const t = m.t, u = hnU(t), k = tv(C, "size") / 100, F = tv(C, "fuse");
    for (const f of [0, .5, .8]) setTimeout(() => sfx("Switch1", .3, 1 + f * .4), F * f);
    await tween(F, EASE.in, (v) => { m.lamp = 1 + v * 1.6; }); m.kill();
    C.hit(); sfx("Explosion1", .5); sfx("Fire3", .35); const fp = feet(t);
    const h = hnPx("pi_pexp", { x: m.x * .4 + OX(t) * .6, y: fp.y }, t, 1.3 * k, { filter: "sepia(1) saturate(4.5) hue-rotate(-18deg) brightness(1.1)" }); tfStopAfter(h, 1100, 300); clip("003_hit_fire", hnBody(t, .45), { scale: t.s * 1.0 * k });
    ring(fp, { rgb: "255,170,80", r0: 10, r1: 170 * u * k, ms: 440, w: 7 }); impactRays(hnBody(t, .35), nP(C, 10), 20 * u, 150 * u * k, 260, "255,200,120");
    shake(10, 320); flash("#ffcf9a", .3, 20, 220).catch(() => {}); crack(fp, u); hnDmg(C, t, "fire", 2);
    for (let i = 0; i < nP(C, 8); i++) ember("hit", fp.x + rnd(-40, 40) * u, fp.y - rnd(0, 40) * u, "255,150,60", { life: rnd(700, 1200) });
    await wait(220); hnPuffs(fp.x, fp.y - 20 * u, { n: nP(C, 10), r: 26 * u * k, rgb: "70,62,56", life: 1000, sx: 34 * u, sy: 10 * u, rise: .05, a: .5 });
    await wait(360); } });

// ───────── Venomous Cloud Trap: HR + 20 poison + Poisoned
hnTrap("hn_venom", { name: "Venomous Cloud Trap", icon: "ic_venomous-cloud-trap", tag: "Trap · tier 5 · caught targets: HR + 20 poison and Poisoned",
  intro: "A hiss, then a thick sickly-green mist rolls low out of the box and wraps round the target. Corrosion bubbles sizzle and pop on it while it hunches over, and the cloud thins out.",
  tune: [T("roll", "Mist rolls in (ms)", 360, 150, 800, 10), T("size", "Cloud size (%)", 100, 60, 170, 5), T("dmg", "Damage shown (page)", 33, 1, 99, 1)],
  note: "a hiss, green mist rolls low out of the box and wraps the target, the poison number, bubbles sizzle (Poisoned), it hunches",
  fn: async (C, m) => { const t = m.t, u = hnU(t), k = tv(C, "size") / 100, R = tv(C, "roll"); sfx("Steam", .4); m.pop(); m.fade(260);
    hnPuffs(m.x, m.y - 8 * u, { n: nP(C, 10), r: 22 * u * k, rgb: HN_VENOM, life: R + 600, sx: 8 * u, sy: 4 * u, vx: -face(t) * .12 * u, rise: .01, a: .5 });
    await wait(R * .6);
    hnPuffs(OX(t), OY(t) - (t.lift || 0) - hgt(t) * .4, { n: nP(C, 14), r: 40 * u * k, rgb: "110,160,60", life: 1100, sx: wid(t) * .5, sy: hgt(t) * .3, rise: .012, a: .5 });
    await wait(R * .4); C.hit(); sfx("Poison", .45); clip("059_poison", center(t), { scale: t.s * .85 }); hnFx(flashActor(t, "#a6d86a", 380)); hnDmg(C, t, "poison"); statusBeat(t);
    hnFx(lean(t, 8 * t.baseFlip, 220).then(() => lean(t, 0, 420))); hnFx(squash(t, 1.03, .94, 200).then(() => squash(t, 1, 1, 380)));
    for (let i = 0; i < nP(C, 10); i++) { const fx = rnd(-.4, .4), fy = rnd(.15, .8), d = rnd(0, 500), r = rnd(3, 7) * u;
      addP("hit", { x: 0, y: 0, life: d + 420, draw: (c, p) => { const e = p.t - d; if (e < 0) return; const v = e / 420, b = hnBody(t, fy), x = b.x + fx * wid(t), y = b.y - v * 12 * u;
        c.strokeStyle = `rgba(190,240,120,${v < .8 ? .9 : (1 - v) * 4.5})`; c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, r * (v < .8 ? .5 + v * .6 : 1.2 + (v - .8) * 3), 0, 7); c.stroke(); } }); }
    await wait(720); } });

// ───────── Soul Mirror Trap: the bearer's next offensive spell hits itself instead (then ends)
// the pane: brass frame, pale glass, rune ticks on the frame, one sheen band; sx = width squash (folding), h = rise 0..1
function hnPane(c, x, yb, W, Hf, { h = 1, sx = 1, sheen = -1, a = 1, crackK = 0 } = {}, u = 1) { if (a <= 0 || h <= 0 || sx <= 0) return; const H = Hf * h, w = W * sx;
  c.save(); c.globalCompositeOperation = "source-over"; c.globalAlpha = a; c.beginPath(); c.rect(x - w / 2 - 4 * u, yb - H - 4 * u, w + 8 * u, H + 6 * u); c.clip();
  const gr = c.createLinearGradient(x - w / 2, yb - Hf, x + w / 2, yb); gr.addColorStop(0, "rgba(210,230,255,.5)"); gr.addColorStop(1, "rgba(140,170,220,.28)"); c.fillStyle = gr; c.fillRect(x - w / 2, yb - Hf, w, Hf);
  if (sheen >= 0 && sheen <= 1) { const sxp = x - w / 2 + (w + Hf * .4) * sheen - Hf * .2; c.fillStyle = "rgba(255,255,255,.55)"; c.beginPath(); c.moveTo(sxp - 6 * u, yb); c.lineTo(sxp + 2 * u, yb); c.lineTo(sxp + Hf * .3 + 2 * u, yb - Hf); c.lineTo(sxp + Hf * .3 - 6 * u, yb - Hf); c.closePath(); c.fill(); }
  c.strokeStyle = "#a8864a"; c.lineWidth = 3 * u; c.strokeRect(x - w / 2, yb - Hf, w, Hf); c.strokeStyle = "#5b4422"; c.lineWidth = 1 * u; c.strokeRect(x - w / 2 + 2 * u, yb - Hf + 2 * u, w - 4 * u, Hf - 4 * u);
  c.globalCompositeOperation = "lighter"; for (let i = 0; i < 5; i++) { const yy = yb - Hf * (.15 + i * .18); glow(c, x - w / 2, yy, 4 * u, "160,220,255", .8); glow(c, x + w / 2, yy, 4 * u, "160,220,255", .8); }
  c.globalCompositeOperation = "source-over"; if (crackK > 0) { c.strokeStyle = `rgba(255,255,255,${.9 * a})`; c.lineWidth = 1.4 * u; const cx = x, cy = yb - Hf * .55;
    for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2 + .4; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(an) * W * .5 * crackK, cy + Math.sin(an) * Hf * .4 * crackK); c.stroke(); } }
  c.restore(); }
hnTrap("hn_mirror", { name: "Soul Mirror Trap", icon: "ic_soul-mirror-trap", tag: "Trap · tier 5 · caught targets: their next offensive spell targets themselves instead",
  intro: "A tall brass-framed, rune-etched mirror pane rises out of the box in front of the target, a sheen runs across the glass, then the pane folds edge-on into the target's chest and leaves a small glowing rune that fades. Payoff (option): when the target casts, its spell hits an invisible pane right in front of it with a glass ring, bends back into the caster, and the pane cracks and shatters.",
  rules: "The ◆ beat is the pane folding into the first caught target: that is where the game sets the Soul Mirror status. The payoff plays later, when that creature casts an offensive spell (the spell's own number is the game's; the page shows one).",
  tune: [TO("pay", "Show the payoff (later, when it casts)", ["No", "Yes"], 0), T("rise", "Pane rises (ms)", 220, 120, 600, 10), T("sheen", "Sheen sweep (ms)", 240, 150, 700, 10), T("fold", "Pane folds in (ms)", 220, 120, 600, 10), T("size", "Pane size (%)", 100, 70, 140, 5), T("dmg", "Spell damage on itself (page)", 24, 1, 99, 1)],
  note: "a rune mirror pane rises in front of the target, a sheen runs across it, it folds into the chest as a rune (Soul Mirror); optional payoff",
  fn: async (C, m, i) => { const t = m.t, u = hnU(t), k = tv(C, "size") / 100, s = { h: 0, sx: 1, sheen: -1, a: 1 }, W = 34 * u * k, Hf = hgt(t) * .78 * k, px = lerp(m.x, OX(t), .3), yb = OY(t) + 4 * u;
    sfx("Shield1", .4); m.pop(); m.fade(200);
    addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (s.dead) { p.dead = true; return; } hnPane(c, lerp(px, OX(t), 1 - s.sx), lerp(yb, OY(t) - (t.lift || 0) - hgt(t) * .25, 1 - s.sx), W, Hf * (.4 + .6 * s.sx), s, u); } });
    await tween(tv(C, "rise"), EASE.outBack, (v) => { s.h = v; }); sfx("Ice4", .3); await tween(tv(C, "sheen"), EASE.sine, (v) => { s.sheen = v; }); s.sheen = -1;
    sfx("Reflection", .4); await tween(tv(C, "fold"), EASE.in, (v) => { s.sx = 1 - v; }); s.dead = true;
    C.hit(); statusBeat(t); const q = hnBody(t, .55); hnFx(flashActor(t, "#cfe6ff", 300)); sparks(q, nP(C, 6), "190,230,255", .4);
    addP("hit", { x: q.x, y: q.y, life: 900, draw: (c, p, v) => { const b = hnBody(t, .55), al = v < .2 ? v / .2 : 1 - (v - .2) / .8, r = 9 * u; glow(c, b.x, b.y, 22 * u, "160,220,255", .7 * al);
      c.strokeStyle = `rgba(230,245,255,${al})`; c.lineWidth = 1.6 * u; c.beginPath(); c.arc(b.x, b.y, r, 0, 7); c.moveTo(b.x, b.y - r * 1.3); c.lineTo(b.x, b.y + r * 1.3); c.moveTo(b.x - r * .8, b.y - r * .4); c.lineTo(b.x + r * .8, b.y + r * .4); c.stroke(); } });
    await wait(320);
    if (!(TF_PAGE && tv(C, "pay") === 1 && C.R.indexOf(true) === i)) return;
    // payoff (page shows it after the trigger; the game plays this part when the redirected spell resolves: TF_GAME.variant "payoff")
    await hnMirrorPay(C, t); } });
async function hnMirrorPay(C, t) { const u = hnU(t), hd = hnBody(t, .6), pane = { x: OX(t) + face(t) * 62 * u, y: OY(t) - (t.lift || 0) - hgt(t) * .55 }, s = { a: 0, crack: 0 };
  await wait(300); sfx("Darkness1", .3); addP("hit", { x: hd.x, y: hd.y, life: 360, draw: (c, p, v) => glow(c, hnBody(t, .6).x + face(t) * 18 * u, p.y, 18 * u * v, "170,120,255", .9) }); await wait(340);
  sfx("Magic1", .3); await fly({ x: hd.x + face(t) * 18 * u, y: hd.y }, pane, { ms: 200, draw: (c) => { glow(c, 0, 0, 16 * u, "170,120,255", .95); glow(c, 0, 0, 6 * u, "255,255,255", 1); } });
  addP("hit", { x: 0, y: 0, life: 900, draw: (c, p, v) => { s.a = v < .15 ? v / .15 : v > .7 ? (1 - v) / .3 : 1; hnPane(c, pane.x, OY(t) + 4 * u, 34 * u, hgt(t) * .78, { a: s.a * .9, crackK: s.crack }, u); } });
  sfx("Ice4", .45); sfx("Reflection", .35); ring(pane, { rgb: "200,230,255", r0: 6, r1: 60 * u, ms: 320, sy: 1, w: 3, layer: "hit" }); hnFx(tween(160, EASE.out, (v) => { s.crack = v; }));
  await fly(pane, hnBody(t, .5), { ms: 220, arc: 40 * u, draw: (c) => { glow(c, 0, 0, 16 * u, "170,120,255", .95); glow(c, 0, 0, 6 * u, "255,255,255", 1); } });
  clip("101_darkness_one_1", hnBody(t, .5), { scale: t.s * .7 }); hitReact(t, "normal"); gameNum(t, tv(C, "dmg"), { element: "dark" });
  await wait(260); sfx("Crash", .45); shards("hit", pane, "200,225,255", nP(C, 14), .45); await wait(380); }

// ───────── Lock-On: an action, 10 MP: allies get +2 to checks against the target until Zarg's next turn; all hit → Weak
function hnReticle(t, ctl) { const u = hnU(t);
  addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (ctl.dead) { p.dead = true; return; } const q = hnBody(t, .55), ms = p.t, cl = Math.min(1, ms / ctl.close), r = lerp(120, 30, EASE.outCubic(cl)) * u * ctl.k;
    const tk = ctl.tick, A = ctl.a, pu = ctl.pulse; if (A <= 0) return; c.lineCap = "round";
    glow(c, q.x, q.y, r * 1.4, HN_RED, (.18 + .4 * pu) * A);
    c.strokeStyle = `rgba(${HN_RED},${.95 * A})`; c.lineWidth = 2.4 * u; c.setLineDash([10 * u, 6 * u]); c.lineDashOffset = -ms / 30; c.beginPath(); c.arc(q.x, q.y, r * (1 + pu * .25), 0, 7); c.stroke(); c.setLineDash([]);
    c.lineWidth = 3 * u; for (let i = 0; i < 4; i++) { if (tk <= i) continue; const an = i * Math.PI / 2 - Math.PI / 2, k = EASE.outBack(Math.min(1, (tk - i))), r0 = r * lerp(2, 1.2, k), r1 = r * lerp(2.4, .55, k);
      c.strokeStyle = `rgba(${HN_WHITE},${A})`; c.beginPath(); c.moveTo(q.x + Math.cos(an) * r0, q.y + Math.sin(an) * r0); c.lineTo(q.x + Math.cos(an) * r1, q.y + Math.sin(an) * r1); c.stroke(); } } }); }
// the lasting mark: a small crosshair glyph floating over the head (page preview; in the game the Locked On status's aeCue)
function hnLockGlyph(t, ctl) { const u = hnU(t);
  addP("hit", { x: 0, y: 0, life: 600000, draw: (c, p) => { if (ctl.dead) { p.dead = true; return; } const h = hnBody(t, 1.08), e = Math.min(1, p.t / 260), br = .8 + .2 * Math.cos(p.t / 4000 * Math.PI * 2), A = ctl.a * e * br, r = 9 * u * EASE.outBack(e);
    glow(c, h.x, h.y, r * 2.2, HN_RED, .4 * A); c.strokeStyle = `rgba(${HN_RED},${A})`; c.lineWidth = 2 * u; c.beginPath(); c.arc(h.x, h.y, r, 0, 7); c.stroke();
    c.strokeStyle = `rgba(${HN_WHITE},${A})`; c.lineWidth = 1.6 * u; for (let i = 0; i < 4; i++) { const an = i * Math.PI / 2; c.beginPath(); c.moveTo(h.x + Math.cos(an) * r * .45, h.y + Math.sin(an) * r * .45); c.lineTo(h.x + Math.cos(an) * r * 1.5, h.y + Math.sin(an) * r * 1.5); c.stroke(); } } }); }
def("hn_lockon", { who: "zarg", boss: "hun", foes: 1, name: "Lock-On", icon: "ic_lock-on", tag: "Active · an action, 10 MP: until your next turn allies' checks against the target get +2; if every check hits, it also suffers Weak",
  intro: "Zarg raises a hand to his eye and squints down the line. A dashed red reticle closes in round the target and four white ticks snap inward one after another; on lock it pulses once. A small red crosshair glyph then floats over the target for as long as the mark lasts.",
  rules: "The ◆ beat is the lock pulse: that is where the game puts Locked On on the target (and spends the 10 MP). The floating glyph after it is the lasting mark (the status's aeCue in the game); the page shows it for a few seconds. The re-mark on a kill is the same move on the new target.",
  tune: [T("aim", "Hand to the eye (ms)", 260, 120, 600, 10), T("close", "Reticle closes in (ms)", 520, 250, 1000, 10), T("ticks", "Ticks snap in (ms each)", 70, 30, 160, 5), T("size", "Reticle size (%)", 100, 60, 160, 5),
    T("linger", "Lasting mark shown on the page (ms)", 2000, 600, 5000, 100), T("hold", "Hold after (ms)", 300, 100, 1000, 20)],
  beats: [
    { name: "Aim", note: "hand to the eye, a squint: a small amber glint at the eye", run: async (C) => { const a = WA(), u = hnU(a); C.t = TF_PAGE ? ORC : (tfFoes()[0] || ORC); sfx("Equip1", .3);
      hnFx(lean(a, -4 * a.baseFlip, tv(C, "aim"))); const e = { x: OX(a) + face(a) * wid(a) * .12, y: OY(a) - hgt(a) * .8 };
      addP("hit", { x: e.x, y: e.y, life: tv(C, "aim") + 200, draw: (c, p, v) => { const k = Math.sin(v * Math.PI); glow(c, p.x, p.y, 16 * u * k, HN_AMBER, .7 * k); glow(c, p.x, p.y, 5 * u * k, HN_WHITE, k); } });
      await wait(tv(C, "aim")); } },
    { name: "Reticle", note: "a dashed red reticle closes in, four ticks snap inward one by one", run: async (C) => { const t = C.t; C.ret = { close: tv(C, "close"), k: tv(C, "size") / 100, tick: 0, a: 1, pulse: 0 }; hnReticle(t, C.ret);
      await wait(tv(C, "close") * .7); for (let i = 0; i < 4; i++) { sfx("Cursor2", .25, 1 + i * .06); await tween(tv(C, "ticks"), EASE.lin, (v) => { C.ret.tick = i + v; }); } await wait(tv(C, "close") * .3 - tv(C, "ticks") * 4 > 0 ? tv(C, "close") * .3 - tv(C, "ticks") * 4 : 0); } },
    { name: "Lock", gate: true, note: "one pulse: Locked On (10 MP)", run: async (C) => { const t = C.t, a = WA(); markGate(); sfx("Key", .4); ring(hnBody(t, .55), { rgb: HN_RED, r0: 20, r1: 80 * hnU(t), ms: 380, sy: 1, w: 3, layer: "hit" });
      hnFx(flashActor(t, "#ff9a8a", 260)); hnFx(lean(a, 0, 200)); if (TF_PAGE) gameNum(a, 10, { kind: "spend", resource: "mp" });
      await tween(160, EASE.out, (v) => { C.ret.pulse = v; }); await tween(260, EASE.in, (v) => { C.ret.pulse = 1 - v; C.ret.a = 1 - v; }); C.ret.dead = true; } },
    { name: "Mark", note: "the small crosshair glyph floats over the target (the lasting mark)", run: async (C) => { const g = { a: 1 }; hnLockGlyph(C.t, g); await wait(TF_PAGE ? tv(C, "linger") : 400);
      if (TF_PAGE) { await tween(300, EASE.out, (v) => { g.a = 1 - v; }); g.dead = true; } await wait(tv(C, "hold")); } },
  ] });

// ───────── Track: battle payoff — the first strike against the tracked prey: +SL Accuracy, on a hit + HR + 15 damage
def("hn_track", { who: "zarg", boss: "hun", foes: 1, name: "Track · the prey", icon: "ic_track", tag: "Active (field) · 10 MP, opposed WLP + INS: in the conflict, your first Accuracy Check against the prey gets +SL; on a hit, + HR + 15 damage",
  intro: "On Zarg's first strike against the prey he tracked, faint footprints appear one after another along the floor from him to it, and flare amber under its feet. Then the strike lands with a heavier impact: an amber bloom, rays and a short hit-stop.",
  rules: "The ◆ beat is the heavier impact: that is where the game adds the HR + 15 (the strike itself is the attack's own animation: stand-in on the page). The trail and the flare play just before the attack. Field tracking has no stage animation.",
  tune: [T("prints", "Footprints", 8, 4, 14, 1), T("step", "Footprint every (ms)", 70, 30, 150, 5), T("size", "Flare size (%)", 100, 60, 170, 5), T("dmg", "Damage shown incl. HR + 15 (page)", 41, 1, 99, 1), T("hold", "Hold after (ms)", 400, 150, 1200, 20), HN_TP()],
  beats: [
    { name: "Trail", note: "footprints appear one after another along the floor, Zarg to the prey", run: async (C) => { const a = WA(), t = TF_PAGE ? ORC : (tfFoes()[0] || ORC); C.t = t; const N = tv(C, "prints"), A = feet(a), B = feet(t), ang = Math.atan2(B.y - A.y, B.x - A.x);
      sfx("Stare", .25); for (let i = 0; i < N; i++) { const f = (i + .6) / (N + .6), x = lerp(A.x, B.x, f), y = lerp(A.y, B.y, f), sd = i % 2 ? 1 : -1, u = tokenScaleAt(y) * 170 / 170, ox = -Math.sin(ang) * 7 * sd * u, oy = Math.cos(ang) * 3 * sd * u;
        addP("ground", { x: x + ox, y: y + oy, life: 1400 + (N - i) * tv(C, "step"), draw: (c, p, v) => { const al = v < .1 ? v / .1 : v > .7 ? (1 - v) / .3 : 1, s = u * .9; c.save(); c.translate(p.x, p.y); c.rotate(ang); c.scale(1, .45);
          glow(c, 0, 0, 14 * s, HN_AMBER, .35 * al); c.fillStyle = `rgba(255,200,120,${.75 * al})`; c.beginPath(); c.ellipse(0, 0, 6 * s, 4.4 * s, 0, 0, 7); c.fill();
          for (let k = -1; k <= 1; k++) { c.beginPath(); c.arc(7.5 * s, k * 4.2 * s, 1.9 * s, 0, 7); c.fill(); } c.restore(); } });
        if (i % 2 === 0) sfx("SE_BTL_FootStepGrass_1", .22); await wait(tv(C, "step")); } } },
    { name: "Flare", note: "the trail flares amber under the prey", run: async (C) => { const t = C.t, u = hnU(t), k = tv(C, "size") / 100; sfx("Flash2", .3);
      ring(feet(t), { rgb: HN_AMBER, r0: 10, r1: 90 * u * k, ms: 460, w: 5 }); addP("ground", { x: feet(t).x, y: feet(t).y, life: 600, draw: (c, p, v) => { c.save(); c.translate(p.x, p.y); c.scale(1, .3); glow(c, 0, 0, 80 * u * k, HN_AMBER, .7 * Math.sin(v * Math.PI)); c.restore(); } });
      for (let i = 0; i < nP(C, 6); i++) ember("hit", feet(t).x + rnd(-30, 30) * u, feet(t).y - rnd(0, 10), "255,180,80", { life: rnd(600, 1000) }); await wait(260); } },
    ...ccSI("the first strike (the attack's own animation)", async (C) => { const a = WA(), t = C.t; await stepIn(a, t, 340, "DashA"); await lean(a, -12 * a.baseFlip, 90); sfx("wswing", .35); await lean(a, 16 * a.baseFlip, 80); clip("006_slash_physical", center(t), { scale: t.s, z: 4000 }); sfx("wslash", .45); }),
    { name: "Heavy impact", gate: true, note: "the strike's impact gets heavier: amber bloom, rays, a short hit-stop, the bigger number", run: async (C) => { const t = C.t, u = hnU(t), b = hnBody(t, .5); markGate();
      sfx("SE_BTL_HitBlowM", .5); sfx("SE_BTL_HitBlowS", .35); await hitstop(70); bloom(b, 110 * u, "255,190,90", 420); impactRays(b, nP(C, 12), 16 * u, 170 * u, 280, "255,214,150"); flash("#ffe2b0", .22, 20, 180).catch(() => {}); shake(6, 200);
      hitReact(t, "strong"); gameNum(t, tv(C, "dmg")); await wait(260); if (TF_PAGE) await backHome(WA(), { quiet: true }); await wait(tv(C, "hold")); } },
  ] });
