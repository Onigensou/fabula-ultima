// ═════════ Rituals in battle — Begin / Channel / Complete Ritual (core p.121). HOST-NEUTRAL (move-engine).
// Loads after core-martial head + takeover. The ritual's colour follows its discipline; every circle, rune ring and
// pillar is a pixelfx clip (Aegis Field's gold set) recoloured by a filter. No floating text: the clock and the
// Ritual card are the game's own.
Object.assign(GROUPS, { rit: "Rituals in battle" });
const RT_DISC = ["Arcanism", "Chimerism", "Elementalism", "Entropism", "Ritualism", "Spiritism"];
// [filter over the gold pixelfx palette, rgb for rings / motes / flashes]
const RT_HUE = [
  ["none", "255,214,120"],                                         // Arcanism: gold
  ["hue-rotate(70deg) saturate(1.3)", "130,230,120"],              // Chimerism: green
  ["hue-rotate(-28deg) saturate(1.6)", "255,130,70"],              // Elementalism: ember orange
  ["hue-rotate(225deg) saturate(1.4)", "180,120,255"],             // Entropism: violet
  ["hue-rotate(165deg) saturate(.7) brightness(1.1)", "150,200,255"], // Ritualism: silver blue
  ["saturate(.25) brightness(1.25)", "245,245,255"],               // Spiritism: white
];
const TD = () => TO("disc", "Discipline (colour)", RT_DISC, 4);
const rtHue = (C) => RT_HUE[tv(C, "disc")] || RT_HUE[0];
// a pixelfx clip, three layers, with the discipline filter
function rtPx(C, key, pt, h, { rate = 1, loop = false } = {}) { const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() };
  const f = rtHue(C)[0], filter = f === "none" ? "" : f, o = { pt, scale: h / (c.h * .55), rate, loop, ...(filter ? { filter } : {}) };
  const L = [clip("px_" + key + "_back", pt, { ...o, parent: $("fground") }), clip("px_" + key + "_front", pt, { ...o, z: 3990 }), clip("px_" + key + "_light", pt, { ...o, z: 3991, blend: "plus-lighter" })];
  return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; }
// motes drifting up out of the circle
function rtMotes(C, a, n, spread = 70) { const rgb = rtHue(C)[1];
  for (let i = 0; i < n; i++) ember("hit", OX(a) + rnd(-spread, spread) * a.s, OY(a) - rnd(0, 18) * a.s, rgb, { vy: rnd(-.16, -.06) }); }

// ═════════ Begin Ritual — the circle is drawn and the first push fills it.
def("begin", { who: "hina", boss: "rit", side: "ally", foes: 1, name: "Begin Ritual", icon: "i_rit", tag: "Objective · a Ritual Clock appears · first push",
  intro: "The caster steps forward and draws the Ritual: a wide magic circle spins up on the floor in the discipline's colour, and a ring of runes lifts around their feet. The roll is the first push: on a success the circle flares and motes rise, on a miss it only flickers. Then it settles into a faint glow and fades (the clock on the HUD keeps the progress).",
  rules: "INS + WLP vs DL 10. Success = the circle flares (the clock fills by the game's own numbers). Miss = it flickers and dims. Nothing is paid yet.",
  tune: [TD(), TO("res", "First push", ["Success", "Miss"], 0), T("size", "Circle size (%)", 100, 60, 160, 5), T("draw", "Drawing time (ms)", 900, 400, 1600, 20), T("motes", "Motes on the flare", 14, 0, 30, 1), T("dim", "Scene dim (%)", 25, 0, 70, 5)],
  beats: [
    { name: "Step forward", note: "Magic4", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 400, "#0a0714").catch(() => {}); stepOut(a, 40 * a.s).catch(() => {}); await wait(160); sfx("magic4", .45); flashActor(a, `rgb(${rtHue(C)[1]})`, 320).catch(() => {}); await wait(240); } },
    { name: "Draw the circle", note: "pixelfx circle + rune ring, Magic3", run: async (C) => { const a = WA(), s = tv(C, "size") / 100;
      C.circle = rtPx(C, "aeg_circle", feet(a), hgt(a) * 2.2 * s, { rate: 3933 / Math.max(400, tv(C, "draw") * 2.2) });
      sfx("magic3", .3); ring(feet(a), { rgb: rtHue(C)[1], r0: 30, r1: 170 * s, ms: tv(C, "draw"), w: 3, s: a.s });
      await wait(tv(C, "draw") * .5); C.runes = rtPx(C, "aeg_runes", feet(a), hgt(a) * 1.5 * s, { loop: true }); await wait(tv(C, "draw") * .5); } },
    { name: "First push", gate: true, note: "success: flare + motes · miss: flicker", run: async (C) => { const a = WA(), rgb = rtHue(C)[1]; markGate();
      if (tv(C, "res") === 0) { sfx("Saint2", .35); sfx("Up1", .3); bloom(center(a), 120 * a.s, rgb, 420); ring(feet(a), { rgb, r0: 40, r1: 200 * a.s, ms: 520, w: 5, s: a.s }); rtMotes(C, a, tv(C, "motes")); flashActor(a, "#ffffff", 260).catch(() => {}); }
      else { sfx("Switch1", .35); for (let i = 0; i < 3; i++) { flash(`rgb(${rgb})`, .08, 0, 90).catch(() => {}); await wait(110); } }
      await wait(620); } },
    { name: "Settle", note: "the circle fades to a glow, the caster steps back", run: async (C) => { const a = WA(); fdim(0, 500).catch(() => {});
      if (C.runes) C.runes.stop(600); if (C.circle) C.circle.stop(700); await stepBack(a); await wait(300); } },
  ] });

// ═════════ Channel Ritual — an ally (or the caster) feeds power into the circle.
def("channel", { who: "hina", boss: "rit", side: "ally", foes: 1, name: "Channel Ritual", icon: "i_rit", tag: "Objective · anyone · pushes a Ritual Clock",
  intro: "The helper lifts a hand toward the caster. A thread of light in the ritual's colour arcs over and sinks into the caster's circle, which pulses once. On a success the pulse is bright and motes rise; on a miss the thread frays halfway and fizzles.",
  rules: "INS + WLP vs the clock's DL. The clock's own numbers show how far it moved.",
  tune: [TD(), TO("who", "Who channels", ["An ally (Blanche)", "The caster herself"], 0), TO("res", "Result", ["Success", "Miss"], 0), T("fly", "Thread flight (ms)", 520, 250, 900, 20), T("arc", "Thread arc (px)", 90, 0, 200, 10)],
  beats: [
    { name: "Reach out", note: "the helper lifts a hand, Up2", run: async (C) => { const a = WA(), h = tv(C, "who") === 0 ? (ACT.blanche || moveTarget(0)) : a; C.h = h; sfx("Up2", .35);
      C.glow = rtPx(C, "aeg_circle", feet(a), hgt(a) * 1.8, { rate: 1.6 }); await lean(h, -6 * h.baseFlip, 160); flashActor(h, `rgb(${rtHue(C)[1]})`, 260).catch(() => {}); await wait(160); } },
    { name: "The thread", gate: true, note: "light arcs into the circle", run: async (C) => { const a = WA(), rgb = rtHue(C)[1], ok = tv(C, "res") === 0, to = feet(a), from = C.h === a ? hand(a) : hand(C.h); markGate();
      sfx("Starlight", .35);
      const dest = ok ? to : { x: lerp(from.x, to.x, .55), y: lerp(from.y, to.y, .55) - tv(C, "arc") * .5 };
      await fly(from, dest, { ms: ok ? tv(C, "fly") : tv(C, "fly") * .55, arc: tv(C, "arc"), draw: (c) => { glow(c, 0, 0, 16, rgb, .8); c.fillStyle = "#fff"; c.beginPath(); c.arc(0, 0, 3, 0, Math.PI * 2); c.fill(); } });
      if (ok) { sfx("Saint1", .3); ring(to, { rgb, r0: 20, r1: 150 * a.s, ms: 480, w: 4, s: a.s }); bloom(center(a), 90 * a.s, rgb, 360); rtMotes(C, a, 10); }
      else { sfx("Miss", .3); for (let i = 0; i < 10; i++) ember("hit", dest.x + rnd(-14, 14), dest.y + rnd(-14, 14), rgb, { vy: rnd(.02, .08) }); }
      await wait(520); } },
    { name: "Settle", run: async (C) => { lean(C.h, 0, 180).catch(() => {}); if (C.glow) C.glow.stop(500); await wait(500); } },
  ] });

// ═════════ Complete Ritual — the Magic Check: a pillar of light, or the ritual twists.
def("complete", { who: "hina", boss: "rit", side: "ally", foes: 1, name: "Complete Ritual", icon: "i_rit", tag: "Objective · pay the MP · the Magic Check",
  intro: "The caster raises both hands over the full circle. The scene dims, the rune ring spins fast, and a pillar of light in the discipline's colour rises out of it. Success: the pillar blooms white and settles into falling motes. Twisted: the pillar cracks, turns dark violet and collapses inward with a dark burst and a shake.",
  rules: "Discipline Magic Check vs the potency DL. MP is paid either way (the game's own MP number). What the Ritual does is narrated; this is only the release.",
  tune: [TD(), TO("res", "Result", ["Success", "Twisted"], 0), T("dim", "Scene dim (%)", 55, 0, 85, 5), T("charge", "Charge-up (ms)", 900, 400, 1600, 20), T("pillar", "Pillar size (%)", 100, 60, 160, 5), T("shk", "Twist shake (px)", 10, 0, 24, 1)],
  beats: [
    { name: "Hands up", note: "the circle returns, runes spin fast, Magic4", run: async (C) => { const a = WA(); fdim(tv(C, "dim") / 100, 500, "#06040e").catch(() => {}); stepOut(a, 40 * a.s).catch(() => {});
      sfx("magic4", .45); C.circle = rtPx(C, "aeg_circle", feet(a), hgt(a) * 2.3, { rate: 1.4 }); await wait(260);
      C.runes = rtPx(C, "aeg_runes", feet(a), hgt(a) * 1.6, { rate: 2.2, loop: true }); liftTo(a, 10 * a.s, 300).catch(() => {}); await wait(120); } },
    { name: "Charge", note: "motes gather, ChargingA", run: async (C) => { const a = WA(), rgb = rtHue(C)[1], n = Math.round(tv(C, "charge") / 60); sfx("ChargingA", .35);
      for (let i = 0; i < n; i++) { const an = rnd(0, Math.PI * 2), r = rnd(90, 160) * a.s, p = { x: OX(a) + Math.cos(an) * r, y: OY(a) - hgt(a) * .4 + Math.sin(an) * r * .5 };
        fly(p, center(a), { ms: 380, draw: (c) => glow(c, 0, 0, 7, rgb, .8) }).catch(() => {}); await wait(60); } } },
    { name: "Release", gate: true, note: "success: pillar + white bloom · twisted: crack + dark burst", run: async (C) => { const a = WA(), rgb = rtHue(C)[1], s = tv(C, "pillar") / 100; markGate();
      if (tv(C, "res") === 0) { sfx("Saint3", .4); sfx("Powerup", .3); C.p = rtPx(C, "aeg_pillar", feet(a), hgt(a) * 2.8 * s); flash("#ffffff", .3, 0, 300).catch(() => {}); await wait(600);
        bloom(center(a), 180 * a.s, "255,255,255", 520); ring(feet(a), { rgb, r0: 40, r1: 260 * a.s, ms: 700, w: 5, s: a.s }); rtMotes(C, a, 24, 110); await wait(900); }
      else { sfx("Saint3", .3); C.p = rtPx(C, "aeg_pillar", feet(a), hgt(a) * 2.8 * s, { rate: .8 }); await wait(420);
        sfx("crack", .45); sfx("darkness3", .45); flash("#3a0a4a", .45, 0, 260).catch(() => {}); if (C.p) C.p.stop(160); if (C.runes) C.runes.stop(160);
        pxfx("dark_implosion", center(a), hgt(a) * 1.3); shake(tv(C, "shk"), 420).catch(() => {}); flashActor(a, "#7a2a9a", 500).catch(() => {}); await wait(520);
        sfx("Explosion2", .35); pxfx("dark_burst", feet(a), hgt(a) * 1.2); bbShiver(a, 500).catch(() => {}); await wait(800); } } },
    { name: "Settle", run: async (C) => { const a = WA(); fdim(0, 600).catch(() => {}); liftTo(a, 0, 260, EASE.in).catch(() => {});
      for (const k of ["runes", "circle", "p"]) if (C[k]) C[k].stop(500); await stepBack(a); await wait(300); } },
  ] });
