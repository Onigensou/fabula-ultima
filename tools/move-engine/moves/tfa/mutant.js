// ═════════ Mutant (Techno Fantasy Atlas) — Theriomorphosis, the 12 therioforms, Genoclepsis, Ecdysis, Biophagy, therioform strikes.
// HOST-NEUTRAL (move-engine). Loads after head.js. Zarg stands in for the Mutant on the page.
// Art: pixelfx only for the signature looks (pxfx_mu_*: the surge in a flesh-red ramp, one clip set per form, wings authored
// as fu/mu-wings); small procedural accents (motes, eye glints, strands) are drawn here. No floating text, no cut-ins.
//
// The 12 therioforms are separate Active items in the world, so each one is ONE entry in MU_FORMS:
//   motif(C, a)  the beat that plays when the form manifests (inside Theriomorphosis / Genoclepsis), awaits ~500-700 ms
//   last(a)      the LASTING look for the scene: a looping overlay on the battler, returns { stop() }
// The game plays the chosen forms' motifs in order inside the Theriomorphosis take; the lasting looks need a persistent
// token overlay that outlives the animation (cleared when the forms end: Guard, KO, re-use, scene end).

// ───────── helpers
// play a pixelfx clip set (only the layers it has), sized against a body: k = 1 → the stock pixelfx character matches the body
function muFx(key, pt, a, { k = 1, loop = false, opacity = 1, filter = "", rate = 1, flip = false, z = 3990 } = {}) {
  const any = M.clips["px_" + key + "_front"] || M.clips["px_" + key + "_back"] || M.clips["px_" + key + "_light"]; if (!any) return { stop: () => Promise.resolve() };
  const scale = hgt(a) * k / 76, L = [];
  for (const [ly, o] of [["back", { parent: $("fground") }], ["front", { z }], ["light", { z: z + 1, blend: "plus-lighter" }]]) {
    if (M.clips["px_" + key + "_" + ly]) L.push(clip("px_" + key + "_" + ly, pt, { scale, rate, loop, opacity, filter, flip, ...o })); }
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) };
}
// a long-lived overlay drawn every frame until stopped (lasting looks); draw(c, now) — now in ms for idle motion
function muLoop(layer, draw, update = null) { const h = { on: true }, t0 = Date.now();
  addP(layer, { x: 0, y: 0, life: 1e9, update: (p) => { if (!h.on) { p.dead = true; p.t = p.life; } else if (update) update(Date.now() - t0); },
    draw: (c) => { if (h.on) draw(c, Date.now() - t0); } });
  return { stop: () => { h.on = false; return Promise.resolve(); } }; }
// page-only stand-in beats (the game plays its own attack / the enemy's hit)
const muSI = (name, run) => (TF_PAGE ? [{ name: "Stand-in · " + name, note: "not part of the animation", run }] : []);
const muAll = (list) => ({ stop: (ms) => Promise.all(list.map((h) => h && h.stop && h.stop(ms))) });
const muFlipOf = (a) => face(a) < 0;
const muShoulder = (a, side = 0) => ({ x: OX(a) - face(a) * wid(a) * (.18 + side * .14), y: OY(a) - (a.lift || 0) - hgt(a) * .66 });
const muEye = (a) => ({ x: OX(a) + face(a) * wid(a) * .1, y: OY(a) - (a.lift || 0) - hgt(a) * .84 });
const MU_FLESH = "235,80,90", MU_DARK = "120,20,40";
const MU_ELEM = { air: "134,226,162", bolt: "195,142,224", dark: "160,128,255", earth: "220,170,110", fire: "255,150,60", ice: "150,215,240", light: "255,230,140", poison: "120,210,120", physical: "230,230,230" };
// a CSS tint for a white/gold clip, by element (Ecdysis' resistance shimmer)
const MU_HUE = { air: 125, bolt: 280, dark: 265, earth: 30, fire: 15, ice: 195, light: 48, poison: 110 };
const muTint = (el) => `sepia(1) saturate(7) hue-rotate(${(MU_HUE[el] ?? 48) - 38}deg) brightness(1.05)`;
// motes that stream from p to q (life drain, essence) — small accent
function muStream(from, to, rgb, { n = 12, ms = 700, spread = 60, r = 5 } = {}) { for (let i = 0; i < n; i++) {
  const s = { x: from.x + rnd(-spread, spread) * .5, y: from.y + rnd(-spread, spread) * .5 }; (async () => { await wait(i * (ms / n) * .6); homing("hit", s, to, rgb, { ms: ms * rnd(.8, 1.1), arc: spread, r }); })().catch(() => {}); } }
// the 20+ HP-loss status proc cue (the game shows the status icon itself)
async function muStatus(t, st) { statusBeat(t);
  if (st === "Slow") { sfx("down1", .3); flashActor(t, "#c38ee0", 520).catch(() => {}); await squash(t, 1.06, .9, 220); await squash(t, 1, 1, 260); }
  else if (st === "Weak") { sfx("Darkness1", .25); flashActor(t, "#bfe8c8", 520).catch(() => {}); await lean(t, -10 * t.baseFlip, 220); await lean(t, 0, 260); }
  else if (st === "Dazed") { sfx("Paralyze1", .3); for (let i = 0; i < 3; i++) addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 1.02, life: 900, draw: (cx, p, u) => { const an = u * 7 + i * 2.1; glow(cx, p.x + Math.cos(an) * 30 * t.s, p.y + Math.sin(an) * 8 * t.s, 12, "255,226,120", .9 * (1 - u)); } }); await wait(500); }
  else if (st === "Poisoned") { sfx("Poison", .35); flashActor(t, "#7fd07f", 520).catch(() => {}); for (let i = 0; i < 8; i++) addP("hit", { x: OX(t) + rnd(-.3, .3) * wid(t), y: OY(t) - hgt(t) * rnd(.3, .8), vy: -.04, life: rnd(500, 800), draw: (cx, p, u) => glow(cx, p.x, p.y + p.vy * u * 600, 7, "140,220,110", .8 * (1 - u)) }); await wait(500); }
  else await wait(400); }

// ───────── the 12 therioforms
const MU_FORMS = {
  amphibia: { name: "Amphibia", rgb: "110,210,235",
    motif: async (C, a) => { sfx("Water1", .4); sfx("SE_WATER", .25); muFx("mu_splash", feet(a), a, { k: 1.05 }); flashActor(a, "#8fe6ff", 560).catch(() => {});
      for (let i = 0; i < nP(C, 8); i++) { const sd = i % 2 ? 1 : -1; addP("hit", { x: OX(a) + sd * wid(a) * .12, y: OY(a) - hgt(a) * (.62 + rnd(0, .1)), life: rnd(400, 700), draw: (c, p, u) => glow(c, p.x + sd * u * 10, p.y, 6, "160,240,255", .9 * Math.sin(u * Math.PI)) }); }
      await wait(620); },
    last: (a) => muLoop("hit", (c, now) => { const k = .5 + .5 * Math.sin(now / 320); glow(c, OX(a) + face(a) * wid(a) * .08, OY(a) - (a.lift || 0) - hgt(a) * .66, 18 * a.s, "150,235,255", .3 * k);
      // little bubbles rising off the skin (a wet, gilled body)
      for (let i = 0; i < 6; i++) { const u = ((now / 1800) + i / 6) % 1, x = OX(a) + Math.sin(i * 2.3 + u * 6) * wid(a) * .28, y = OY(a) - (a.lift || 0) - hgt(a) * (.15 + u * .8), r = (2.5 + (i % 3)) * a.s, al = Math.sin(u * Math.PI);
        c.strokeStyle = `rgba(190,245,255,${.8 * al})`; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke(); c.fillStyle = `rgba(255,255,255,${.7 * al})`; c.fillRect(x - r * .4, y - r * .5, 1.5, 1.5); } }) },
  arpaktida: { name: "Arpaktida", rgb: "255,190,80",
    motif: async (C, a) => { sfx("Growl", .4); sfx("Stare", .3); const e = muEye(a);
      addP("hit", { x: e.x, y: e.y, life: 600, draw: (c, p, u) => { const s = Math.sin(u * Math.PI); glow(c, p.x, p.y, 34 * s * a.s, "255,190,80", .9); c.fillStyle = `rgba(255,250,220,${s})`; c.fillRect(p.x - 16 * s, p.y - 1, 32 * s, 2); } });
      await wait(200); sfx("wslash", .4); muFx("mu_claw", { x: OX(a) + face(a) * wid(a) * .3, y: OY(a) - hgt(a) * .1 }, a, { k: .8, flip: muFlipOf(a) }); await wait(420); },
    last: (a) => muLoop("hit", (c, now) => { const e = muEye(a), k = .55 + .45 * Math.sin(now / 260); for (const dx of [-5, 5]) { glow(c, e.x + dx * a.s, e.y, 18 * a.s, "255,170,60", .85 * k); glow(c, e.x + dx * a.s, e.y, 5 * a.s, "255,250,220", k); } }) },
  dynamotheria: { name: "Dynamotheria", rgb: "205,150,95",
    motif: async (C, a) => { sfx("Monster3", .35); await squash(a, 1.12, .86, 160); sfx("SE_JUMPLANDA", .5); sfx("Earth1", .35);
      muFx("mu_stomp", feet(a), a, { k: 1.25 }); shake(10, 260); await squash(a, 1.1, 1.1, 220); await wait(260); },
    last: (a) => { a.kx = 1.1; a.ky = 1.1; setPos(a, a.dx, a.dy); const d = muLoop("ground", (c, now) => { const k = .5 + .5 * Math.sin(now / 500); glow(c, OX(a), OY(a), 80 * a.s, "170,120,70", .3 * k);
      for (let i = 0; i < 5; i++) { const u = ((now / 1600) + i / 5) % 1, x = OX(a) + (i - 2) * wid(a) * .22; glow(c, x, OY(a) - u * hgt(a) * .35, 4 * a.s, "210,170,120", .55 * Math.sin(u * Math.PI)); } });
      return { stop: (ms) => { d.stop(); return squash(a, 1, 1, 200); } }; } },
  electrophora: { name: "Electrophora", rgb: "195,142,224",
    motif: async (C, a) => { sfx("Thunder3", .35); muFx("mu_thunder", feet(a), a, { k: .9 }); flashActor(a, "#d6a8ff", 420).catch(() => {}); shake(6, 200); await wait(650); },
    last: (a) => muFx("bolt_static_orbit1", feet(a), a, { k: 1.4, loop: true }) },
  neurophagodia: { name: "Neurophagodia", rgb: "120,230,220",
    motif: async (C, a) => { sfx("Darkness2", .3); sfx("Absorb2", .35); const h = tfHead(a);
      for (let i = 0; i < nP(C, 10); i++) { const an = rnd(0, Math.PI * 2), r = rnd(120, 200) * a.s; homing("hit", { x: h.x + Math.cos(an) * r, y: h.y + Math.sin(an) * r * .6 }, h, "140,240,225", { ms: rnd(420, 620), arc: 60, r: 5 }); }
      await wait(380); muFx("mu_soul", feet(a), a, { k: 1 }); await wait(320); },
    last: (a) => muFx("mu_wisp", { x: OX(a) - face(a) * wid(a) * .35, y: OY(a) - (a.lift || 0) - hgt(a) * .55 }, a, { k: .45, loop: true }) },
  placophora: { name: "Placophora", rgb: "175,205,230",
    motif: async (C, a) => { sfx("Earth2", .35); sfx("Flash2", .25); const h = muFx("mu_plates", feet(a), a, { k: .85, flip: true }); flashActor(a, "#cfe4f2", 380).catch(() => {});
      await wait(700); h.stop(200); },
    last: (a) => muFx("mu_plates", feet(a), a, { k: .85, loop: true, opacity: .32, flip: true }) },
  pneumophora: { name: "Pneumophora", rgb: "134,226,162",
    motif: async (C, a) => { sfx("Wind4", .35); sfx("Wind2", .3); const j = [muFx("mu_jet", muShoulder(a, 0), a, { k: .55 }), muFx("mu_jet", muShoulder(a, 1), a, { k: .45 })];
      windWisps(tfMid(a), { n: nP(C, 10), r: 160 * a.s, rgb: "180,255,205", ms: 520 }); await wait(640); j.forEach((h) => h.stop(200)); },
    last: (a) => muAll([muFx("mu_jet", muShoulder(a, 0), a, { k: .38, loop: true, opacity: .75 }), muFx("mu_jet", muShoulder(a, 1), a, { k: .3, loop: true, opacity: .6 })]) },
  polypoda: { name: "Polypoda", rgb: "200,110,180",
    motif: async (C, a) => { sfx("Twine", .4); sfx("Water2", .3); muFx("mu_tendrils", feet(a), a, { k: 1.05 }); await wait(700); },
    last: (a) => muFx("mu_ink", feet(a), a, { k: .6, loop: true, opacity: .5 }) },
  pterotheria: { name: "Pterotheria", rgb: "236,192,184",
    motif: async (C, a) => { sfx("Wind2", .35); sfx("Evasion1", .3); muFx("mu_feathers", tfMid(a), a, { k: .9 }); C.muWings = muFx("mu_wings", muShoulder(a, -.9), a, { k: 1.05, loop: true });
      await liftTo(a, 34 * a.s, 420); await wait(200); },
    last: (a, C) => { const w = (C && C.muWings) || muFx("mu_wings", muShoulder(a, -.9), a, { k: 1.05, loop: true }); if (C) C.muWings = null; const base = a.lift || 34 * a.s;
      const bob = muLoop("ground", (c) => { glow(c, OX(a), OY(a), 46 * a.s, "0,0,0", .25); }, (now) => { a.lift = base + Math.sin(now / 300) * 5 * a.s; setPos(a, a.dx, a.dy); });
      return { stop: (ms) => { w.stop(ms); bob.stop(); return liftTo(a, 0, 260); } }; } },
  pyrophora: { name: "Pyrophora", rgb: "255,150,60",
    motif: async (C, a) => { sfx("Fire3", .35); const h = muFx("mu_firering", feet(a), a, { k: .55, rate: 1.5 }); flashActor(a, "#ffb070", 420).catch(() => {}); await wait(640); tfStopAfter(h, 300, 300); },
    last: (a) => muAll([muFx("mu_firevent", muShoulder(a, 0), a, { k: 1.5, loop: true }), muFx("mu_firevent", muShoulder(a, 1), a, { k: 1.25, loop: true, opacity: .9 })]) },
  tachytheria: { name: "Tachytheria", rgb: "255,240,180",
    motif: async (C, a) => { sfx("DashA", .45); speedLines(true, { angle: 0, alpha: .35 }); muFx("mu_dust", feet(a), a, { k: .35, opacity: .8, flip: !muFlipOf(a) });
      for (let i = 0; i < 4; i++) { afterimage(a, { opacity: .45, ms: 380 }); await slide(a, (i % 2 ? -1 : 1) * 14 * a.s, 70, a.dy); }
      await slide(a, 0, 80, a.dy); speedLines(false); await wait(200); },
    last: (a) => { const h = { on: true }; (async () => { while (h.on && !FAST) { afterimage(a, { opacity: .28, ms: 420 }); await wait(560); } })().catch(() => {});
      return { stop: () => { h.on = false; return Promise.resolve(); } }; } },
  toxicophora: { name: "Toxicophora", rgb: "130,210,110",
    motif: async (C, a) => { sfx("Poison", .4); sfx("Water3", .25); muFx("mu_acid", { x: OX(a) + face(a) * wid(a) * .3, y: OY(a) }, a, { k: .75 }); flashActor(a, "#9ae080", 420).catch(() => {}); await wait(620); },
    last: (a) => muAll([muFx("mu_drip", hand(a), a, { k: .55, loop: true }),
      muLoop("hit", (c, now) => { for (let i = 0; i < 3; i++) { const u = ((now / 1400) + i / 3) % 1; glow(c, OX(a) + (i - 1) * wid(a) * .2, OY(a) - hgt(a) * (.2 + u * .6), 6 * a.s, i % 2 ? "170,110,210" : "130,210,110", .45 * Math.sin(u * Math.PI)); } })]) },
};
const MU_KEYS = Object.keys(MU_FORMS), MU_NAMES = MU_KEYS.map((k) => MU_FORMS[k].name);
// which forms: the game passes them in the variant ({ forms: ["pterotheria", ...] }); the page uses the pickers
const MU_GV = (() => { if (TF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const muForms = (C, n = 3) => { if (MU_GV && Array.isArray(MU_GV.forms)) return MU_GV.forms.filter((k) => MU_FORMS[k]).slice(0, n);
  const out = [MU_KEYS[tv(C, "fa")], MU_KEYS[tv(C, "fb")]]; const c = tv(C, "fc"); if (c > 0) out.push(MU_KEYS[c - 1]); return [...new Set(out)].slice(0, n); };
const muGreater = (C) => (MU_GV ? !!MU_GV.greater : tv(C, "fc") > 0);

// the shared shell: pay the HP (red pulse + clench + the number), the organic burst
async function muPay(C, a, cost) { sfx("Down2", .35); sfx("SE_BTL_HitBlowL", .3); flashActor(a, "#ff3048", 380).catch(() => {});
  bloom(tfMid(a), 80 * a.s, MU_FLESH, 380); await squash(a, .9, 1.08, 140);
  if (typeof gameNum === "function") gameNum(a, cost, { kind: "loss", isHit: false }); await squash(a, .96, 1.02, 120); }
async function muBurst(C, a, { short = false } = {}) { sfx("Monster1", .35); sfx("Darkness2", .25);
  // mu_surge is exported at scale 1, so k is doubled. r2 note "too big": Burst size slider, default 50% of r1's 1.8
  const bs = (C.cfg && C.cfg.burst != null ? C.cfg.burst : 50) / 100;
  const s = muFx("mu_surge", feet(a), a, { k: 1.8 * bs, flip: muFlipOf(a) }); bloom(tfMid(a), 120 * a.s * bs, MU_FLESH, 420); flashActor(a, "#ff6878", 320).catch(() => {}); shake(8, 220);
  await squash(a, 1.12, .9, 110); await squash(a, 1, 1, 160); await wait(short ? 120 : 220); s.stop(200); }
// the motifs, overlapping by the gap, then every lasting look; handles go in C.last
async function muManifest(C, a, forms, gap) { C.last = [];
  for (let i = 0; i < forms.length; i++) { const f = MU_FORMS[forms[i]]; const run = f.motif(C, a).then(() => { C.last.push(f.last(a, C)); });
    if (i < forms.length - 1) await wait(gap); else await run; }
  await wait(120); }
async function muEnd(C, ms = 260) { if (C.last) await Promise.all(C.last.map((h) => h && h.stop && h.stop(ms))); C.last = []; }

const MU_TP = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const MU_PICK = () => [TO("fa", "Form A", MU_NAMES, 8), TO("fb", "Form B", MU_NAMES, 3), TO("fc", "Form C (Greater Theriomorphosis)", ["None", ...MU_NAMES], 0)];

// ═════════ Theriomorphosis
def("mu_therio", { status: "approved", changes: [{"id":"r2-burst","re":"The Burst vfx sequence is too big, the visual itself is fine, but it's a bit too big, lower the vfx sprite size down a bit","text":"The flesh-red surge is now half its r1 size, with a new Burst size (%) slider to fine-tune it. The same burst plays in Genoclepsis, so it's smaller there too. While in there I found the red flash, glow and shake after the surge were accidentally switched off in r1; they play again now, scaled with the burst."}], who: "zarg", boss: "mut", foes: 1, name: "Theriomorphosis", icon: "ic_theriomorphosis", tag: "Skill · an action · ⅓ of your current HP · up to two therioforms",
  intro: "Zarg pays the price: a red pulse, a clench, the HP he spends. His body bursts in a flesh-red surge, then each chosen form manifests with its own motif, one after the other. He ends on the forms' lasting looks, which in the game stay on him for the rest of the scene.",
  rules: "The 12 forms are separate items in the game, and each has its own motif and lasting look. Pick Form A and Form B; set Form C to see Greater Theriomorphosis (three forms, then a gold flourish for the extra action). The HP cost number is one third of current HP.",
  tune: [...MU_PICK(), T("cost", "HP cost shown", 27, 5, 99, 1), T("gap", "Between forms (ms)", 480, 150, 900, 10), T("hold", "Lasting look hold (ms)", 1800, 400, 4000, 100), T("burst", "Burst size (%)", 50, 25, 150, 5), MU_TP()],
  beats: [
    { name: "Pay the HP", note: "red pulse, clench, the HP cost number", run: async (C) => { await muPay(C, WA(), tv(C, "cost")); await wait(120); } },
    { name: "Burst", note: "the flesh-red surge out of the body", run: async (C) => { await muBurst(C, WA()); } },
    { name: "Manifest", gate: true, note: "each form's motif in turn, ending on its lasting look", run: async (C) => { markGate(); await muManifest(C, WA(), muForms(C), tv(C, "gap")); } },
    { name: "Extra action (Greater)", note: "only with three forms: a gold flourish for the extra action", run: async (C) => { if (!muGreater(C)) return; const a = WA();
      sfx("Up1", .4); sfx("Success_1", .3); clip("052_powerup_2", feet(a), { scale: a.s }); ring(feet(a), { rgb: "255,214,120", r0: 20, r1: 120, ms: 520, w: 4, s: a.s });
      await squash(a, 1.06, .94, 110); await squash(a, 1, 1, 140); await wait(300); } },
    { name: "Lasting look", note: "what stays on the battler for the scene (page: held, then cleared)", run: async (C) => { await wait(tv(C, "hold")); await muEnd(C); } },
  ] });

// ═════════ Genoclepsis
def("mu_geno", { status: "approved", who: "zarg", boss: "mut", foes: 1, name: "Genoclepsis", icon: "ic_genoclepsis", tag: "Passive · after you damage an NPC · steal their therioforms",
  intro: "After Zarg's hit lands on an NPC, a strand of its essence is pulled out of it and into him. He pays the Theriomorphosis HP on the spot and turns into the stolen forms in one quick burst, shorter than a full Theriomorphosis.",
  rules: "The hit is a stand-in for any attack. In the game the GM picks which forms the NPC gives; the motif and lasting look are the same as in Theriomorphosis.",
  tune: [...MU_PICK(), T("cost", "HP cost shown", 22, 5, 99, 1), T("pull", "Essence pull (ms)", 700, 300, 1400, 20), T("gap", "Between forms (ms)", 360, 150, 900, 10), T("hold", "Lasting look hold (ms)", 1600, 400, 4000, 100), MU_TP()],
  beats: [
    ...muSI("Zarg's attack", async () => { const a = WA(), t = ORC; await stepIn(a, t, 380, "DashA"); sfx("SE_BTL_HitBlowM", .45); clip("001_hit_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 21); await wait(220); await backHome(a, { quiet: true }); }),
    { name: "Steal", note: "a strand of essence pulled from the foe into Zarg", run: async (C) => { const a = WA(), t = ORC, from = tfMid(t), to = tfMid(a), L = tv(C, "pull");
      sfx("Absorb1", .4); flashActor(t, "#ff6070", 300).catch(() => {}); bloom(tfMid(t), 70 * t.s, MU_FLESH, 380);
      addP("hit", { x: from.x, y: from.y, life: L, draw: (c, p, u) => { const k = EASE.outCubic(Math.min(1, u * 1.6)), x = lerp(p.x, to.x, k), y = lerp(p.y, to.y, k) - Math.sin(k * Math.PI) * 50 * a.s, al = u > .8 ? (1 - u) / .2 : 1;
        c.strokeStyle = `rgba(${MU_FLESH},${.7 * al})`; c.lineWidth = 3 * a.s; c.beginPath(); c.moveTo(p.x, p.y); c.quadraticCurveTo((p.x + x) / 2, Math.min(p.y, y) - 50 * a.s, x, y); c.stroke(); glow(c, x, y, 18 * a.s, MU_FLESH, .9 * al); } });
      muStream(from, to, "255,120,130", { n: nP(C, 12), ms: L * .9, spread: 50 * t.s }); await wait(L); sfx("Monster2", .3); muFx("mu_essence", feet(a), a, { k: 1 }); flashActor(a, "#ff7080", 320).catch(() => {}); await wait(200); } },
    { name: "Pay + burst", note: "the HP cost and a short burst", run: async (C) => { const a = WA(); await muPay(C, a, tv(C, "cost")); await muBurst(C, a, { short: true }); } },
    { name: "Manifest", gate: true, note: "the stolen forms, quicker", run: async (C) => { markGate(); await muManifest(C, WA(), muForms(C, 2), tv(C, "gap")); } },
    { name: "Lasting look", note: "held, then cleared (page)", run: async (C) => { await wait(tv(C, "hold")); await muEnd(C); } },
  ] });

// ═════════ Ecdysis
const MU_ECD_EL = ["air", "bolt", "dark", "earth", "fire", "ice", "light", "poison"];
const MU_ECD_HIT = { air: "091_wind_one_1", bolt: "005_hit_thunder", dark: "101_darkness_one_1", earth: "086_earth_one_1", fire: "003_hit_fire", ice: "004_hit_ice", light: "097_light_one_2", poison: null };
def("mu_ecdysis", { status: "approved", who: "zarg", boss: "mut", foes: 1, name: "Ecdysis", icon: "ic_ecdysis", tag: "Passive · after non-physical damage · 10 HP · Resistance to that type",
  intro: "An elemental hit lands on Zarg. He spends 10 HP and sheds his skin: a pale husk of him peels off and crumbles away, and a shimmer in the element's colour settles over the new skin (the Resistance). With Greater Ecdysis the shed also cleans off his statuses and strips any scene-long spells, which pop off as sparks.",
  rules: "The hit is a stand-in (the enemy's own animation in the game). The shimmer takes the colour of the damage type he now resists.",
  tune: [TO("el", "Damage type", MU_ECD_EL, 4), TO("gr", "Greater Ecdysis", ["Off", "On: cleanse + strip scene spells"], 0), T("shed", "Shed (ms)", 700, 300, 1400, 20), T("hold", "Shimmer hold (ms)", 900, 300, 2000, 50), MU_TP()],
  beats: [
    ...muSI("an elemental hit on Zarg", async (C) => { const a = WA(), el = MU_ECD_EL[tv(C, "el")], k = MU_ECD_HIT[el]; sfx(el === "fire" ? "Fire1" : el === "ice" ? "Ice1" : el === "bolt" ? "Thunder3" : el === "poison" ? "Poison" : "Magic1", .4);
      if (k) clip(k, center(a), { scale: a.s }); else muFx("mu_acid", feet(a), a, { k: .7 }); hitReact(a, "normal"); gameNum(a, 24, { element: el }); await wait(500); }),
    { name: "Shed", gate: true, note: "10 HP, a pale husk peels off and crumbles", run: async (C) => { const a = WA(), L = tv(C, "shed");
      markGate(); sfx("Blow1", .3); sfx("SE_manto", .4); if (typeof gameNum === "function") gameNum(a, 10, { kind: "loss", isHit: false });
      const husk = battlerCopy(a, $("ffx"), OX(a), OY(a) - (a.lift || 0), { h: hgt(a), flip: a.flip, z: 4300, filter: "grayscale(1) sepia(.35) brightness(1.9) contrast(.7)", opacity: .95 });
      flashActor(a, "#ffffff", 300).catch(() => {}); await squash(a, .94, 1.04, 110); squash(a, 1, 1, 160).catch(() => {});
      const x0 = OX(a), dir = -face(a);
      let fl = 0; await tween(L, EASE.outCubic, (u) => { husk.set({ x: x0 + dir * 80 * a.s * u, y: OY(a) - 10 * a.s * Math.sin(u * Math.PI), opacity: .95 * (1 - u * u), sx: 1 + .08 * u, sy: 1 - .12 * u, rot: dir * 10 * u });
        if (u > fl) { fl += .2; shards("hit", { x: x0 + dir * 80 * a.s * u, y: OY(a) - hgt(a) * rnd(.3, .8) }, "240,232,215", 3, .25); } });
      husk.remove(); shards("hit", { x: x0 + dir * 50 * a.s, y: OY(a) - hgt(a) * .5 }, "230,220,200", nP(C, 16), .45); dustBurst(feet(a), { n: nP(C, 8), s: a.s, rgb: "210,200,185" }); } },
    { name: "Resist", note: "the element's shimmer settles over the new skin", run: async (C) => { const a = WA(), el = MU_ECD_EL[tv(C, "el")];
      sfx("Saint2", .3); sfx("BattleCursor_2", .3); const w = muFx("mu_ward", feet(a), a, { k: 1.05, filter: muTint(el), loop: true }); twinkles(tfMid(a), { n: nP(C, 10), r: 60 * a.s, rgb: MU_ELEM[el] });
      await wait(tv(C, "hold")); w.stop(260); } },
    { name: "Greater: cleanse", note: "statuses wash off, scene spells pop off as sparks (Greater only)", run: async (C) => { if (!tv(C, "gr")) return; const a = WA();
      sfx("Recovery", .35); clip("045_cure_one_1", feet(a), { scale: a.s }); await wait(260); sfx("Flash1", .3);
      for (let i = 0; i < 3; i++) { const p = { x: OX(a) + (i - 1) * wid(a) * .35, y: OY(a) - hgt(a) * (.55 + i * .12) }; sparks(p, nP(C, 8), "220,200,255", .6); ring(p, { rgb: "220,200,255", r0: 6, r1: 40 * a.s, ms: 360, w: 3, sy: 1, layer: "hit" }); await wait(110); }
      await wait(400); } },
  ] });

// ═════════ Biophagy
def("mu_biophagy", { status: "approved", who: "zarg", boss: "mut", foes: 1, name: "Biophagy", icon: "ic_biophagy", tag: "Passive · in Crisis · after your attack takes HP · recover SL × 5 HP",
  intro: "Zarg, in Crisis, lands a hit. Life motes bleed out of the foe and stream into him, and he heals with the game's heal beat. With Neurophagodia manifested, blue motes follow and he recovers MP too.",
  rules: "The hit is a stand-in for any attack or offensive spell. Plays only when Biophagy is used (in Crisis, after HP loss).",
  tune: [TO("neuro", "Neurophagodia manifested", ["No", "Yes: MP too"], 0), T("hp", "HP shown", 15, 5, 50, 1), T("mp", "MP shown", 7, 1, 30, 1), T("flow", "Drain flow (ms)", 760, 300, 1400, 20), MU_TP()],
  beats: [
    ...muSI("Zarg's attack", async () => { const a = WA(), t = ORC; await stepIn(a, t, 380, "DashA"); sfx("SE_BTL_HitBlowM", .45); clip("001_hit_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 19); await wait(220); await backHome(a, { quiet: true }); }),
    { name: "Drain", gate: true, note: "life motes stream from the foe into Zarg", run: async (C) => { const a = WA(), t = ORC, L = tv(C, "flow");
      markGate(); sfx("Absorb1", .4); flashActor(t, "#ff5060", 320).catch(() => {}); bloom(tfMid(t), 70 * t.s, MU_FLESH, 380);
      muStream(tfMid(t), tfMid(a), "255,90,100", { n: nP(C, 16), ms: L, spread: 70 * t.s, r: 5 });
      if (tv(C, "neuro")) { await wait(160); sfx("Absorb2", .3); muStream(tfMid(t), tfHead(a), "110,170,255", { n: nP(C, 10), ms: L, spread: 60 * t.s, r: 4 }); }
      await wait(L * .85); } },
    { name: "Recover", note: "the game's heal beat (and MP)", run: async (C) => { const a = WA();
      sfx("Heal3", .35); clip("041_heal_one_1", feet(a), { scale: a.s }); muFx("mu_essence", feet(a), a, { k: .9 }); await wait(300);
      if (typeof gameNum === "function") gameNum(a, tv(C, "hp"), { kind: "gain" });
      if (tv(C, "neuro")) { await wait(220); muFx("gm_mp", feet(a), a, { k: .9 }); if (typeof gameNum === "function") gameNum(a, tv(C, "mp"), { kind: "gain", resource: "mp" }); }
      await wait(900); } },
  ] });

// ═════════ Therioform strikes: the converted unarmed hit + the 20+ HP-loss status proc; Polypoda's multi (3)
const MU_STRIKE = [["Electrophora · bolt", "bolt", "mu_hit_bolt", "Slow", "Thunder3"], ["Pneumophora · air", "air", "mu_hit_air", "Weak", "Wind4"],
  ["Pyrophora · fire", "fire", "mu_hit_fire", "Dazed", "Fire1"], ["Toxicophora · poison", "poison", "mu_hit_poison", "Poisoned", "Poison"], ["Polypoda · multi (3), tendril sweep", "physical", null, null, "Twine"]];
def("mu_strike", { status: "approved", who: "zarg", boss: "mut", foes: 3, name: "Therioform strike", icon: "ic_akromorphosis", tag: "Unarmed strike · damage type from the form · 20+ HP lost = a status",
  intro: "Zarg's unarmed strike while a form is manifested. Electrophora, Pneumophora, Pyrophora and Toxicophora turn the hit into their element, and a foe who loses 20 or more HP also takes the form's status (slow, weak, dazed, poisoned). Polypoda's tendrils lash out and sweep three foes at once.",
  rules: "The status beat plays only when the hit takes 20+ HP (slider: Damage shown). The status icon is the game's own. Polypoda hits up to three foes (multi 3).",
  tune: [TO("form", "Form", MU_STRIKE.map((s) => s[0]), 0), T("dmg", "Damage shown", 24, 5, 60, 1), T("gap", "Polypoda: between foes (ms)", 140, 40, 400, 10), MU_TP()],
  beats: [
    { name: "Wind-up", note: "the form's colour gathers in the fist", run: async (C) => { const a = WA(), S = MU_STRIKE[tv(C, "form")], rgb = MU_ELEM[S[1]];
      sfx("Growl", .3); lean(a, -8 * a.baseFlip, 160).catch(() => {}); bloom(hand(a), 50 * a.s, rgb, 420); twinkles(hand(a), { n: nP(C, 6), r: 30 * a.s, rgb }); await wait(320); } },
    { name: "Strike", gate: true, note: "the converted hit (or the tendril sweep)", run: async (C) => { const a = WA(), S = MU_STRIKE[tv(C, "form")], dmg = tv(C, "dmg");
      if (!S[2]) { const F = tfFoes().slice(0, 3); sfx("DashA", .4); await stepOut(a, 60 * a.s); sfx(S[4], .45); sfx("Water2", .3);
        bloom(hand(a), 50 * a.s, "200,110,180", 300); await wait(160); markGate();
        // the tendrils burst up under each foe in turn and lash it
        for (const t of F) { muFx("mu_tendrils", feet(t), t, { k: .75 }); await wait(180); sfx("SE_BTL_HitBlowM", .4); hitReact(t, "normal"); gameNum(t, dmg); await wait(tv(C, "gap")); }
        await wait(300); await stepBack(a); return; }
      const t = ORC; await stepIn(a, t, 360, "DashA"); lean(a, 12 * a.baseFlip, 100).catch(() => {}); sfx("SE_BTL_HitBlowM", .45); sfx(S[4], .35);
      markGate(); muFx(S[2], center(t), t, { k: .8, flip: muFlipOf(a) }); hitReact(t, dmg >= 20 ? "heavy" : "normal"); gameNum(t, dmg, { element: S[1] }); C.proc = dmg >= 20; await wait(320); } },
    { name: "Status proc", note: "20+ HP lost: the form's status", run: async (C) => { const S = MU_STRIKE[tv(C, "form")]; if (!S[3] || !C.proc) return; await muStatus(ORC, S[3]); } },
    { name: "Back", run: async (C) => { if (!MU_STRIKE[tv(C, "form")][2]) return; const a = WA(); lean(a, 0, 140).catch(() => {}); await backHome(a, { quiet: true }); } },
  ] });

// ═════════ Akromorphosis (r7, user note 12-21: "on reaction use it should have a visual effect that reflects the weapon category change")
// Turn start: the player picks a weapon Category for the unarmed strikes. Flesh tendrils whip out of the fist and harden into
// that weapon's shape in bone (pixelfx fu/mu-armmorph, one clip per Category), flash, hold, flake away. The game would play it
// as the answer to the turn-start ask; the strike after it is a page stand-in.
const MU_AKRO = [["Sword", "sword"], ["Dagger", "dagger"], ["Spear", "spear"], ["Heavy", "heavy"], ["Flail", "flail"], ["Brawling (back to fists)", "brawling"],
  ["Arcane", "arcane"], ["Bow (ranged)", "bow"], ["Firearm (ranged)", "firearm"], ["Thrown (ranged)", "thrown"]];
const MU_AKRO_RANGED = new Set(["bow", "firearm", "thrown"]);
def("mu_akro", { status: "approved", who: "zarg", boss: "mut", foes: 1, name: "Akromorphosis", icon: "ic_akromorphosis", tag: "Passive · start of your turn · your unarmed strikes take a weapon Category until your next turn",
  intro: "At the start of Zarg's turn he picks a weapon Category for his fists. Flesh tendrils whip out of his hand, knot into that weapon's shape and harden into bone with a white flash: a serrated blade, a barbed spear, a bone bow, a chitin barrel, a spiked flail... It holds for a moment, then flakes away. His next unarmed strike is that weapon.",
  rules: "One look per Category (pick it in the slider). Bow, firearm and thrown make the strikes ranged. The strike after it is a stand-in for his next unarmed attack. Brawling is the default (choosing nothing plays nothing in the game).",
  tune: [TO("cat", "Category", MU_AKRO.map((c) => c[0]), 0), T("size", "Weapon size (%)", 100, 50, 180, 5), T("pulse", "Flesh pulse (%)", 100, 0, 200, 10), MU_TP()],
  beats: [
    { name: "Clench", note: "a flesh-red pulse in the fist", run: async (C) => { const a = WA(), k = tv(C, "pulse") / 100;
      sfx("Down2", .25); sfx("Monster1", .25); if (k > 0) { bloom(hand(a), 40 * a.s * k, MU_FLESH, 300); flashActor(a, "#ff6878", 260).catch(() => {}); }
      await squash(a, .95, 1.04, 120); await squash(a, 1, 1, 120); } },
    { name: "Morph", gate: true, note: "tendrils lash out and harden into the weapon (pixelfx mu-armmorph)", run: async (C) => { const a = WA(), cat = MU_AKRO[tv(C, "cat")][1];
      markGate(); sfx("Twine", .4); sfx("Absorb1", .25); muFx("mu_akro_" + cat, hand(a), a, { k: tv(C, "size") / 100, flip: muFlipOf(a), z: 4010 });
      await wait(440); sfx("Flash2", .3); sfx(cat === "firearm" ? "Switch2" : "Saint2", .3); await wait(700); } },
    ...muSI("Zarg's next unarmed strike", async (C) => { const a = WA(), t = ORC, cat = MU_AKRO[tv(C, "cat")][1];
      if (MU_AKRO_RANGED.has(cat)) { lean(a, -6 * a.baseFlip, 120).catch(() => {}); sfx(cat === "firearm" ? "gunshot" : cat === "bow" ? "crossbow" : "wswing", .4);
        homing("hit", hand(a), center(t), "235,225,200", { ms: 260, arc: cat === "thrown" ? 50 : 10, r: 5 }); await wait(260); lean(a, 0, 120).catch(() => {}); }
      else { await stepIn(a, t, 340, "DashA"); sfx(cat === "sword" || cat === "dagger" ? "wslash" : cat === "spear" ? "wpierce" : "wblowm", .45); }
      clip(cat === "sword" || cat === "dagger" ? "006_slash_physical" : cat === "spear" || MU_AKRO_RANGED.has(cat) ? "011_pierce_physical" : "001_hit_physical", center(t), { scale: t.s });
      hitReact(t, "normal"); gameNum(t, 18); await wait(260); if (!MU_AKRO_RANGED.has(cat)) await backHome(a, { quiet: true }); }),
  ] });
