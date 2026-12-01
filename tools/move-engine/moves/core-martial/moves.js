// ═════════ Core book martial classes · Counterattack and Hawkeye, which play alone (the takeovers: takeover.js) — HOST-NEUTRAL (move-engine)
// Every number a reviewer may want is in `tune`. Reactions (Counterattack, Crossfire) play alone: the attack around them is
// the game's. No floating text: status words are the game's own number / status display.

def("counter", { changes: [{ id: "v4-dash", re: "DashA sfx plays twice", text: "It plays once now, on the half step. The second one was only in the stand-in attack; the game's normal attack has no run-up sound." }, { id: "v3-counter", re: "Decrease the drama: remove screen dim + speed line", text: "Both are gone, and so is the dim slider. The half step now uses DashA." }], foes: 1, who: "blanche", boss: "wm", name: "Counterattack", icon: "i_counter", tag: "Passive · reaction, then a free attack",
  intro: "The enemy's swing has finished. The fighter turns the blow aside (they were hit) or slips past it (it missed), a glint runs up the blade, and the answer is coming. The free attack then plays its own weapon animation.",
  rules: "Only the opening ships. The enemy's swing before it and the attack after it are stand-ins here.",
  tune: [TO("take", "The enemy's attack", ["Hit: turned aside", "Missed: sidestep"], 0), T("stop", "Freeze on the clash (ms)", 140, 0, 400, 10), T("glint", "Glint time (ms)", 420, 150, 900, 10), T("slip", "Step distance (px)", 46, 10, 120, 2), T("parts", "Particle density (%)", 100, 0, 250, 10)],
  beats: [
    { name: "Read the blow", note: "guard comes up", run: async (C) => { const a = WA(); sfx("guard", .4); await lean(a, -7 * a.baseFlip, 150); } },
    { name: "Turn it aside / slip past", note: "clash in gold sparks, or a sidestep with afterimages", run: async (C) => { const a = WA(), v = moveVariant(), miss = v ? v === "miss" : tv(C, "take") === 1, d = tv(C, "slip") * a.s;
      if (miss) { sfx("evade", .5); dustBurst(feet(a), { n: 8, s: a.s * .7 }); afterimage(a, { opacity: .5, ms: 320 }); const m = slide(a, -face(a) * d * .5, 170, d * .55); await wait(60); afterimage(a, { opacity: .4, ms: 300 }); await m; await wait(140); }
      else { const p = { x: OX(a) + face(a) * wid(a) * .42, y: OY(a) - hgt(a) * .12 }; sfx("parry", .6); bbFx("bb_parry", p, a, .8); flash("#fff3d0", .28, 30, 160).catch(() => {}); sparks({ x: p.x, y: p.y - hgt(a) * .42 }, nP(C, 18), BB_GOLD, 1.1); shake(5, 180).catch(() => {});
        await slide(a, -face(a) * d * .5, 110, 0); await hitstop(tv(C, "stop")); } } },
    { name: "Steel glint", gate: true, note: "the answer is coming", run: async (C) => { const a = WA(); sfx("shing", .5); lean(a, 9 * a.baseFlip, 220).catch(() => {}); edgeGlint(a, { ms: tv(C, "glint") }); await wait(tv(C, "glint") * .7); flashActor(a, "#dff0ff", 260).catch(() => {}); markGate(); await wait(tv(C, "glint") * .3); } },
    { name: "Half step in", note: "then the free attack takes over", run: async (C) => { const a = WA(); sfx("dash", .45); dustBurst(feet(a), { n: 6, s: a.s * .7 }); await slide(a, face(a) * 34 * a.s, 170, 0); lean(a, 0, 180).catch(() => {}); await slide(a, 0, 200, 0); } },
  ] });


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
