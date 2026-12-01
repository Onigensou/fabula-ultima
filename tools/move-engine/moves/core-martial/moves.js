// ═════════ Core book martial classes · Hawkeye, which plays alone (the takeovers: takeover.js) — HOST-NEUTRAL (move-engine)
// Every number a reviewer may want is in `tune`. Reactions (Counterattack, Crossfire) play alone: the attack around them is
// the game's. No floating text: status words are the game's own number / status display.

def("hawkeye", { status: "approved", foes: 1, who: "zarg", boss: "ss", name: "Hawkeye", icon: "i_hawkeye", tag: "After Guard without cover · take aim, or a snap shot",
  intro: "Behind the guard, the eye finds its mark. Take aim and the next ranged attack hits harder, or fire at once.",
  rules: "Take aim: the reticle closes on the shooter's own line of sight and the buff beat plays. Snap shot: the opening ships; the shot itself is the weapon's own animation (a stand-in here).",
  tune: [TO("take", "The choice", ["Take aim", "Snap shot"], 0), T("eye", "Eye-glint time (ms)", 460, 200, 1000, 10), T("ret", "Reticle time (ms)", 760, 300, 1500, 10), T("dim", "Scene dim (%)", 35, 0, 70, 5), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "The eye", note: "a star glint at eye level", run: async (C) => { const a = WA(), e = { x: OX(a) + face(a) * wid(a) * .08, y: OY(a) - hgt(a) * .8 }; fdim(tv(C, "dim") / 100, 240, "#080a14").catch(() => {}); sfx("flash2", .4);
      addP("hit", { x: e.x, y: e.y, life: tv(C, "eye"), draw: (c, p, u) => { const s = Math.sin(u * Math.PI) * 34 * a.s; glow(c, p.x, p.y, s * 1.3, BB_GOLD, .9); c.fillStyle = "#fff"; for (const [w, h] of [[1.5, .1], [.1, 1]]) { c.beginPath(); c.moveTo(p.x - s * w, p.y); c.lineTo(p.x, p.y - s * h); c.lineTo(p.x + s * w, p.y); c.lineTo(p.x, p.y + s * h); c.closePath(); c.fill(); } } }); await wait(tv(C, "eye")); } },
    { name: "Aim / fire", gate: true, note: "aim: the line of sight and the buff beat · snap: the reticle snaps shut", run: async (C) => { const a = WA(), v = moveVariant(), snap = v ? v === "snap" : tv(C, "take") === 1;
      if (snap) { const c = center(ORC); sfx("cursor", .4); reticle(c, { r0: 90 * ORC.s, r1: 22 * ORC.s, ms: tv(C, "ret") * .45, hold: 100 }); await wait(tv(C, "ret") * .45); markGate(); sfx("key", .4); await wait(140); }
      else { const ms = tv(C, "ret"), at = { x: OX(a) + face(a) * wid(a) * .75, y: OY(a) - hgt(a) * .62 }; reticle(at, { r0: 84 * a.s, r1: 24 * a.s, ms, rgb: BB_GOLD, hold: 260 }); sfx("cursor", .35); await wait(ms); markGate(); sfx("decide", .4); buffBeat(a); twinkles(at, { n: nP(C, 6), r: 26, rgb: BB_GOLD }); flashActor(a, "#ffe1a8", 320).catch(() => {}); await wait(620); } 
      fdim(0, 260).catch(() => {}); } },
  ] });
