// ═════════ Elementalist (core rulebook) — elemental spells. Loads after head.js. HOST-NEUTRAL (move-engine).
// Keren casts. Every spell opens with the same short cast (a ring of the element at her feet, light gathering in her hand),
// then the element's own beat. The three big single-target spells (Flare, Rift, Thunderbolt: "ignores Resistances") end
// with the same "pierce" cue: a ward of glass shards bursting behind the target in the element's colour.
// No text, no cut-ins: numbers, MISS and status icons are the game's own.
const EL_FIRE = "255,140,60", EL_FIRE_HOT = "255,214,120", EL_EARTH = "214,170,110", EL_EARTH_DK = "120,86,52", EL_BOLT = "255,236,120", EL_BOLT_BLUE = "150,200,255", EL_AIR = "160,255,200", EL_WHITE = "255,250,236";
const elFoes = (C) => ccTargets(C);
const elFoe = () => (TF_PAGE ? ORC : moveTarget(0)) || ORC;
const elHand = (a) => ({ x: OX(a) + face(a) * wid(a) * .34, y: OY(a) - (a.lift || 0) - hgt(a) * .62 });
const elNum = (t, n, el) => { if (TF_PAGE) gameNum(t, n, { element: el }); };
const elOpp = (C) => tv(C, "opp") === 1;
// a pixelfx hit with no back layer (mu_hit_air, mu_hit_fire): front + light only, sized like bbFx
const elHitFx = (key, pt, a, k = 1, rate = 1) => { const c = M.clips["px_" + key + "_front"]; if (!c) return { stop: () => Promise.resolve() }; const o = { scale: hgt(a) * k / (c.h * .55), rate };
  const L = [clip("px_" + key + "_front", pt, { ...o, z: 3990 }), clip("px_" + key + "_light", pt, { ...o, z: 3991, blend: "plus-lighter" })]; return { stop: (ms = 300) => Promise.all(L.map((l) => l.stop(ms))) }; };

// the cast every spell opens with: a ring of the element at her feet, a glow gathering in her hand, motes drawn in
async function elCast(C, rgb, snd, { ms = null, k = 1 } = {}) {
  const a = WA(), L = ms != null ? ms : tv(C, "cast"), h = elHand(a);
  sfx(snd[0], snd[1]); lean(a, -6 * a.baseFlip, 200).catch(() => {}); flashActor(a, "#fff4d8", 260).catch(() => {});
  ring(feet(a), { rgb, r0: 30, r1: 120 * k, ms: L + 200, w: 4, s: a.s });
  addP("field", { x: feet(a).x, y: feet(a).y, life: L + 260, draw: (c, p, u) => { const s = Math.sin(Math.min(1, u * 1.4) * Math.PI / 2) * (u > .8 ? (1 - u) / .2 : 1), r = 70 * a.s * k;
    c.strokeStyle = `rgba(${rgb},${.75 * s})`; c.lineWidth = 2.5; c.beginPath(); c.ellipse(p.x, p.y, r, r * .3, 0, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 6; i++) { const an = u * 2.4 + i * Math.PI / 3; glow(c, p.x + Math.cos(an) * r, p.y + Math.sin(an) * r * .3, 8 * a.s, rgb, .8 * s); } } });
  for (let i = 0; i < 8; i++) { const an = rnd(0, Math.PI * 2); homing("hit", { x: h.x + Math.cos(an) * 110 * a.s, y: h.y + Math.sin(an) * 80 * a.s }, h, rgb, { ms: L * rnd(.6, .95), arc: 30, r: 4 * a.s }); }
  addP("hit", { x: h.x, y: h.y, life: L + 120, draw: (c, p, u) => { const g = EASE.outCubic(Math.min(1, u * 1.15)); glow(c, p.x, p.y, 50 * a.s * g * k, rgb, .85); glow(c, p.x, p.y, 18 * a.s * g * k, "255,255,255", .95); } });
  await wait(L);
}
// "ignores Resistances": a ward of glass shards bursts behind the target in the element's colour
function elPierce(C, t, rgb) { const c0 = center(t), R = hgt(t) * .42 * tv(C, "ward") / 100, dir = -face(t);
  sfx("Crash", .3);
  addP("hit", { x: c0.x, y: c0.y, life: 380, draw: (c, p, u) => { const a = 1 - u; c.strokeStyle = `rgba(${rgb},${.9 * a})`; c.lineWidth = 3;
    c.beginPath(); for (let i = 0; i <= 6; i++) { const an = i / 6 * Math.PI * 2 + Math.PI / 6, r = R * (1 + u * .25); i ? c.lineTo(p.x + Math.cos(an) * r * .55, p.y + Math.sin(an) * r) : c.moveTo(p.x + Math.cos(an) * r * .55, p.y + Math.sin(an) * r); } c.stroke(); } });
  for (let i = 0; i < 14; i++) { const an = rnd(-1.1, 1.1) + (dir < 0 ? Math.PI : 0), sp = rnd(2.5, 6) * t.s;
    addP("hit", { x: c0.x + rnd(-10, 10) * t.s, y: c0.y + rnd(-R * .7, R * .7), vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - 1.2, rot: rnd(0, 6), life: rnd(420, 700),
      draw: (c, p, u) => { c.save(); c.translate(p.x, p.y); c.rotate(p.rot + u * 5); c.fillStyle = `rgba(${rgb},${.85 * (1 - u)})`; c.beginPath(); c.moveTo(0, -9 * t.s); c.lineTo(5 * t.s, 4 * t.s); c.lineTo(-4 * t.s, 6 * t.s); c.closePath(); c.fill();
        c.strokeStyle = `rgba(255,255,255,${1 - u})`; c.lineWidth = 1; c.stroke(); c.restore(); } }); }
}
// jagged stone spires bursting up round a body (Terra; Rift's eruption): back row under the body, front row over it
function elSpires(t, { n = 8, Wd = wid(t) * .6, Hh = hgt(t) * .7, hold = 650, grow = 160 } = {}) { const B = feet(t);
  const sp = Array.from({ length: n }, (_, k) => ({ x: (k / (n - 1) - .5) * 2 * Wd + rnd(-6, 6) * t.s, h: Hh * rnd(.45, 1) * (k === 0 || k === n - 1 ? .6 : 1), w: rnd(8, 14) * t.s, lean: (k / (n - 1) - .5) * -.55 + rnd(-.08, .08), back: k % 2, d: rnd(0, 60) }));
  for (const back of [1, 0]) addP(back ? "field" : "hit", { x: B.x, y: B.y, life: hold + 400, draw: (c, p, u) => { const ms = u * (hold + 400), f = ms > hold ? Math.max(0, 1 - (ms - hold) / 400) : 1;
    for (const s of sp) { if (s.back !== back) continue; const g = EASE.outBack(Math.max(0, Math.min(1, (ms - s.d) / grow))), x = p.x + s.x, y = p.y + (back ? -6 : 6) * t.s, hh = s.h * g * f, tipx = x + s.lean * hh; if (hh <= 1) continue;
      const k1 = { x: lerp(x - s.w, tipx, .45) - s.w * .3, y: y - hh * .42 }, k2 = { x: lerp(x + s.w, tipx, .6) + s.w * .2, y: y - hh * .6 };
      c.fillStyle = `rgba(70,58,50,${f})`; c.beginPath(); c.moveTo(x - s.w, y); c.lineTo(k1.x, k1.y); c.lineTo(tipx, y - hh); c.lineTo(k2.x, k2.y); c.lineTo(x + s.w, y); c.closePath(); c.fill();
      c.fillStyle = `rgba(118,102,88,${f})`; c.beginPath(); c.moveTo(x, y); c.lineTo(tipx, y - hh); c.lineTo(k2.x, k2.y); c.lineTo(x + s.w, y); c.closePath(); c.fill();
      c.strokeStyle = `rgba(186,166,140,${.8 * f})`; c.lineWidth = 1.2; c.beginPath(); c.moveTo(tipx, y - hh); c.lineTo(k2.x, k2.y); c.stroke();
      c.strokeStyle = `rgba(30,24,20,${.85 * f})`; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - s.w, y); c.lineTo(k1.x, k1.y); c.lineTo(tipx, y - hh); c.lineTo(k2.x, k2.y); c.lineTo(x + s.w, y); c.stroke(); } } }); }
async function elShaken(t) { statusBeat(t); sfx("down1", .3); flashActor(t, "#8fb4ff", 420).catch(() => {}); await bbShiver(t, 480); }
// a fireball (Ignis): a glowing core with a short tail of embers
const elFireball = (s) => (c, p) => { glow(c, 0, 0, 30 * s, EL_FIRE, .7); glow(c, 0, 0, 16 * s, EL_FIRE_HOT, .9); glow(c, 0, 0, 7 * s, "255,255,255", 1); };
const EL_TGT = () => [T("n", "Targets", 3, 1, 3, 1)];
const EL_DMG = (v) => [T("dmg", "Page number (HR + bonus)", v, 5, 60, 1)];
const EL_WARD = () => [T("ward", "Pierced ward size (%)", 100, 40, 180, 5)];

// ───────── Flare: one ray of fire, HR + 25, ignores Resistances
def("el_flare", { status: "approved", who: "keren", boss: "ele", foes: 1, name: "Flare", icon: "ic_flare", tag: "Spell · 20 MP · one creature · HR + 25 fire · ignores Resistances",
  intro: "Keren draws heat into one hand until it burns white, then a single thin ray of fire shoots straight into the foe. A pillar of flame bursts up around it and a ward of glass shards cracks apart behind it: this fire goes through Resistances.",
  rules: "The ◆ beat is the ray reaching the foe: the game's damage number. The shard ward is the \"ignores Resistances\" cue (same cue on Rift and Thunderbolt).",
  tune: [T("cast", "Charge (ms)", 620, 300, 1200, 20), T("ray", "Ray reaches the foe (ms)", 170, 80, 400, 10), T("hold", "Ray burns (ms)", 420, 150, 900, 10), T("width", "Ray width (%)", 100, 50, 180, 5), T("pillar", "Flame pillar size (%)", 160, 60, 240, 5), ...EL_WARD(), ...EL_DMG(32)],
  beats: [
    { name: "Charge", note: "a fire ring at her feet, heat gathers to white in her hand", run: async (C) => { const a = WA(); await elCast(C, EL_FIRE, ["Fire1", .3]); sfx("Magic3", .25); flashActor(a, "#ffd8a0", 200).catch(() => {}); } },
    { name: "Ray", gate: true, note: "the ray shoots out, the pillar of flame, the pierced ward", run: async (C) => { const a = WA(), t = elFoe(), A = elHand(a), B = center(t), R = tv(C, "ray"), Hd = tv(C, "hold"), W = 22 * a.s * tv(C, "width") / 100, Tot = R + Hd + 220;
      sfx("Fire3", .4); sfx("Flash2", .25); lean(a, 8 * a.baseFlip, 120).catch(() => {});
      addP("hit", { x: A.x, y: A.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, g = EASE.outCubic(Math.min(1, ms / R)), fade = ms > R + Hd ? 1 - (ms - R - Hd) / 220 : 1, fl = 1 + Math.sin(ms / 22) * .12;
        const ex = lerp(A.x, B.x, g), ey = lerp(A.y, B.y, g), w = W * fl * (ms > R + Hd ? fade : 1);
        c.globalCompositeOperation = "lighter";
        for (const [k, col, al] of [[2.2, EL_FIRE, .35], [1.2, EL_FIRE_HOT, .7], [.45, "255,255,255", 1]]) { c.fillStyle = `rgba(${col},${al * fade})`; bladePoly(c, A.x, A.y, ex, ey, w * k); }
        glow(c, A.x, A.y, w * 2.2, EL_FIRE_HOT, .8 * fade); glow(c, ex, ey, w * 3, EL_FIRE, .8 * fade); c.globalCompositeOperation = "source-over"; } });
      await wait(R); markGate();
      const h = bbFx("fire_pillar", feet(t), t, 1.15 * tv(C, "pillar") / 100, { rate: 1.4 }); tfStopAfter(h, Hd + 500, 300);
      clip("003_hit_fire", B, { scale: t.s * 1.1 }); sfx("SE_BTL_HitFire", .4); sfx("Explosion1", .3); flash("#ffb070", .35, 30, 200); shake(10, 300);
      flashActor(t, "#ffb060", 320).catch(() => {}); hitReact(t, "strong"); elNum(t, tv(C, "dmg"), "fire"); elPierce(C, t, EL_FIRE_HOT);
      for (let i = 0; i < 14; i++) ember("hit", B.x + rnd(-40, 40) * t.s, B.y + rnd(-50, 30) * t.s, EL_FIRE, { life: rnd(600, 1100) });
      await wait(Hd + 260); lean(a, 0, 160).catch(() => {}); await wait(300); } },
  ] });

// ───────── Ignis: a barrage of fireballs, HR + 15 each; Opportunity: Shaken
def("el_ignis", { status: "approved", who: "keren", boss: "ele", foes: 3, name: "Ignis", icon: "ic_ignis", tag: "Spell · 10 × T MP · up to three creatures · HR + 15 fire · Opportunity: Shaken",
  intro: "Keren sweeps her arm and fireballs spark out of thin air around her, one for each target. They arc across the field and burst on the foes. On an Opportunity, each burnt foe shivers (Shaken).",
  rules: "The ◆ beat is the first fireball bursting (the game's damage numbers, one per target). The Shaken cue plays only with the Opportunity.",
  tune: [...EL_TGT(), TO("opp", "Opportunity: Shaken", ["No", "Yes"], 0), T("cast", "Cast (ms)", 420, 200, 900, 20), T("fly", "Fireball flight (ms)", 420, 200, 900, 10), T("gap", "Gap between fireballs (ms)", 110, 0, 300, 10), T("size", "Fireball size (%)", 100, 50, 180, 5), ...EL_DMG(20)],
  beats: [
    { name: "Cast", note: "a fire ring at her feet, the fireballs spark into being around her", run: async (C) => { const a = WA(), n = elFoes(C).length; await elCast(C, EL_FIRE, ["Fire1", .3]);
      C.balls = []; for (let i = 0; i < n; i++) { const p = { x: OX(a) + face(a) * (30 + i * 18) * a.s, y: OY(a) - hgt(a) * (1.05 - i * .2) }; C.balls.push(p); sfx("Fire2", .18);
        addP("hit", { x: p.x, y: p.y, life: 260, draw: (c, q, u) => { c.save(); c.translate(q.x, q.y); elFireball(a.s * tv(C, "size") / 100 * EASE.outBack(Math.min(1, u * 1.6)))(c, q); c.restore(); } }); await wait(70); } } },
    { name: "Barrage", gate: true, note: "the fireballs arc out and burst on each foe", run: async (C) => { const a = WA(), list = elFoes(C), F = tv(C, "fly"), G = tv(C, "gap"); lean(a, 8 * a.baseFlip, 120).catch(() => {});
      const jobs = list.map(async (t, i) => { await wait(i * G); sfx("Fire3", .22); const from = (C.balls && C.balls[i]) || elHand(a), to = center(t);
        await fly(from, to, { ms: F, arc: 60 + i * 25, ease: EASE.in, draw: elFireball(a.s * tv(C, "size") / 100) });
        if (i === 0) markGate();
        clip("066_fire_one_1", to, { scale: t.s * .9 }); const h = elHitFx("mu_hit_fire", to, t, .7); tfStopAfter(h, 600, 200); sfx("SE_BTL_HitFire", .35);
        flashActor(t, "#ffb060", 280).catch(() => {}); hitReact(t, "normal"); elNum(t, tv(C, "dmg"), "fire");
        for (let k = 0; k < 8; k++) ember("hit", to.x + rnd(-30, 30) * t.s, to.y + rnd(-40, 30) * t.s, EL_FIRE, { life: rnd(500, 900) }); });
      await Promise.all(jobs); shake(6, 220); lean(a, 0, 160).catch(() => {}); await wait(360); } },
    { name: "Shaken (Opportunity)", note: "each burnt foe shivers, a cold blue flash", run: async (C) => { if (!elOpp(C)) { await wait(10); return; } const list = elFoes(C); for (const t of list.slice(1)) elShaken(t).catch(() => {}); await elShaken(list[0]); await wait(200); } },
  ] });

// ───────── Rift: a jagged rift of stone opens under one creature, HR + 25, ignores Resistances
def("el_rift", { status: "approved", who: "keren", boss: "ele", foes: 1, name: "Rift", icon: "ic_rift", tag: "Spell · 20 MP · one creature · HR + 25 earth · ignores Resistances",
  intro: "Keren slams her palm toward the ground. A glowing crack races across the field to the foe's feet, the ground tears open beneath it, and the foe sinks into the rift as stone and dirt blast up. A ward of shards cracks apart behind it: this goes through Resistances.",
  rules: "The ◆ beat is the rift erupting under the foe: the game's damage number. The shard ward is the \"ignores Resistances\" cue.",
  tune: [T("cast", "Cast (ms)", 480, 200, 1000, 20), T("crack", "Crack races to the foe (ms)", 420, 200, 900, 10), T("open", "Rift opens (ms)", 220, 80, 500, 10), T("sink", "Foe sinks (px)", 18, 0, 50, 1), T("burst", "Eruption size (%)", 100, 40, 180, 5), ...EL_WARD(), ...EL_DMG(32)],
  beats: [
    { name: "Slam", note: "an earth ring, she slams her palm down", run: async (C) => { const a = WA(); await elCast(C, EL_EARTH, ["Earth1", .3]); sfx("SE_footstamp2", .4); await squash(a, 1.08, .9, 120); squash(a, 1, 1, 200).catch(() => {}); dustBurst(feet(a), { n: 10, s: a.s }); } },
    { name: "Crack", note: "a glowing crack races along the ground to the foe", run: async (C) => { const a = WA(), t = elFoe(), A = feet(a), B = feet(t), L = tv(C, "crack");
      sfx("Earth3", .35); rumble(true, 2);
      const pts = []; for (let i = 0; i <= 18; i++) { const u = i / 18; pts.push([lerp(A.x, B.x, u) + rnd(-6, 6), lerp(A.y, B.y, u) + (i && i < 18 ? rnd(-14, 14) * a.s : 0)]); }
      addP("field", { x: A.x, y: A.y, life: L + tv(C, "open") + 1400, draw: (c, p, u) => { const ms = u * (L + tv(C, "open") + 1400), g = Math.min(1, ms / L), fade = ms > L + 900 ? 1 - (ms - L - 900) / (tv(C, "open") + 500) : 1, n = Math.max(1, Math.floor(g * 18));
        c.lineCap = "round"; for (const [w, col, al] of [[9, EL_EARTH_DK, .7], [4, "255,170,80", .9], [1.5, "255,240,200", 1]]) { c.lineWidth = w * a.s; c.strokeStyle = `rgba(${col},${al * Math.max(0, fade)})`; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i <= n; i++) c.lineTo(pts[i][0], pts[i][1]); c.stroke(); }
        const hx = pts[n][0], hy = pts[n][1]; if (g < 1) glow(c, hx, hy, 26 * a.s, "255,170,80", .9); } });
      for (let i = 0; i < 4; i++) { await wait(L / 4); dustBurst({ x: lerp(A.x, B.x, (i + 1) / 4), y: lerp(A.y, B.y, (i + 1) / 4) }, { n: 5, s: a.s * .8 }); } } },
    { name: "Rift", gate: true, note: "the ground tears open, the foe sinks, stone erupts, the pierced ward", run: async (C) => { const t = elFoe(), B = feet(t), O = tv(C, "open"), Wd = wid(t) * .75;
      sfx("Collapse3", .4); crack(B, t.s * 1.3);
      addP("field", { x: B.x, y: B.y, life: O + 1500, draw: (c, p, u) => { const ms = u * (O + 1500), g = EASE.outBack(Math.min(1, ms / O)), fade = ms > O + 1000 ? 1 - (ms - O - 1000) / 500 : 1;
        c.fillStyle = `rgba(30,18,10,${.9 * fade})`; c.strokeStyle = `rgba(255,160,70,${.9 * fade})`; c.lineWidth = 3; c.beginPath();
        const N = 10; for (let i = 0; i <= N; i++) { const v = i / N, x = p.x + (v - .5) * 2 * Wd, y = p.y - (i % 2 ? 1 : .3) * 12 * t.s * g; i ? c.lineTo(x, y) : c.moveTo(x, y); }
        for (let i = N; i >= 0; i--) { const v = i / N, x = p.x + (v - .5) * 2 * Wd, y = p.y + (i % 2 ? .3 : 1) * 12 * t.s * g; c.lineTo(x, y); } c.closePath(); c.fill(); c.stroke(); } });
      await wait(O); markGate();
      const h = bbFx("dg_dirt", B, t, 1.6 * tv(C, "burst") / 100, { rate: 1.5 }); tfStopAfter(h, 1100, 300); clip("087_earth_one_2", center(t), { scale: t.s * tv(C, "burst") / 100 });
      sfx("Explosion2", .35); sfx("Earth4", .4); shake(14, 380); rumble(false); flash("#ffd8a0", .25, 30, 180);
      slide(t, t.dx, 120, t.dy + tv(C, "sink") * t.s).catch(() => {}); hitReact(t, "strong"); flashActor(t, "#d8a060", 320).catch(() => {}); elNum(t, tv(C, "dmg"), "earth");
      toss("hit", B, (c, p) => { c.fillStyle = `rgb(${EL_EARTH_DK})`; c.fillRect(-5, -5, 10, 10); }, { n: 12, up: .55, spread: .35, life: 900 }); elPierce(C, t, EL_EARTH);
      elSpires(t, { n: 9, Wd: wid(t) * .85, Hh: hgt(t) * .95 * tv(C, "burst") / 100, hold: 700, grow: 120 });
      await wait(520); slide(t, t.dx, 260, t.dy - tv(C, "sink") * t.s).catch(() => {}); await wait(420); } },
  ] });

// ───────── Thunderbolt: lightning from the sky onto one foe, HR + 25, ignores Resistances
def("el_thunder", { status: "approved", who: "keren", boss: "ele", foes: 1, name: "Thunderbolt", icon: "ic_thunderbolt", tag: "Spell · 20 MP · one creature · HR + 25 bolt · ignores Resistances",
  intro: "Keren raises her hand to the sky. The field darkens and static crackles round her fingers, then a single bolt cracks down from above onto the foe with a white flash. A ward of shards cracks apart behind it: this goes through Resistances.",
  rules: "The ◆ beat is the bolt striking: the game's damage number. The shard ward is the \"ignores Resistances\" cue.",
  tune: [T("cast", "Cast (ms)", 480, 200, 1000, 20), T("dark", "Sky darkens (ms)", 380, 100, 900, 10), T("dim", "Darkness (%)", 45, 0, 80, 5), T("bolt", "Bolt flickers", 3, 1, 5, 1), T("size", "Strike size (%)", 100, 50, 180, 5), ...EL_WARD(), ...EL_DMG(32)],
  beats: [
    { name: "Call", note: "a bolt ring, her hand rises, static crackles", run: async (C) => { const a = WA(); lean(a, -10 * a.baseFlip, 220).catch(() => {}); await elCast(C, EL_BOLT, ["Thunder3", .25]);
      sparks(elHand(a), 12, EL_BOLT, .7); sfx("SE_BTL_HitElectric", .2); } },
    { name: "Gathering", note: "the field darkens, a faint flicker overhead", run: async (C) => { const t = elFoe(); fdim(tv(C, "dim") / 100, tv(C, "dark"), "#0a0e22").catch(() => {}); sfx("Thunder1", .2);
      addP("hit", { x: OX(t), y: OY(t) - hgt(t) * 2.2, life: tv(C, "dark"), draw: (c, p, u) => glow(c, p.x, p.y, 90 * t.s, EL_BOLT_BLUE, .35 * Math.sin(u * Math.PI)) }); await wait(tv(C, "dark")); } },
    { name: "Strike", gate: true, note: "the bolt cracks down from the sky, white flash, the pierced ward", run: async (C) => { const t = elFoe(), B = center(t), F = feet(t), top = Math.max(-40, OY(t) - hgt(t) * 4), sz = tv(C, "size") / 100;
      markGate(); flash("#ffffff", .7, 20, 220); shake(16, 420); sfx("Thunder8", .45); sfx("SE_BTL_HitElectric", .35);
      const n = tv(C, "bolt");
      for (let k = 0; k < n; k++) { const pts = []; for (let i = 0; i <= 12; i++) pts.push([F.x + (i && i < 12 ? rnd(-28, 28) * t.s : 0), lerp(top, B.y, i / 12)]);
        addP("hit", { x: F.x, y: F.y, life: 260, draw: (c, p, u) => { const a = 1 - u; c.globalCompositeOperation = "lighter"; c.lineJoin = "round";
          for (const [w, col, al] of [[16, EL_BOLT_BLUE, .35], [6, EL_BOLT, .9], [2, "255,255,255", 1]]) { c.lineWidth = w * t.s * sz; c.strokeStyle = `rgba(${col},${al * a})`; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
          c.globalCompositeOperation = "source-over"; } });
        if (k === 0) { clip("077_thunder_one_2", B, { scale: t.s * sz * 1.2 }); clip("005_hit_thunder", B, { scale: t.s * sz });
          addP("field", { x: F.x, y: F.y, life: 700, draw: (c, p, u) => { const a = 1 - u; glow(c, p.x, p.y, 120 * t.s * sz, EL_BOLT, .55 * a); c.strokeStyle = `rgba(255,255,255,${.8 * a})`; c.lineWidth = 2; c.beginPath(); c.ellipse(p.x, p.y, 70 * t.s * sz * (1 + u), 20 * t.s * sz * (1 + u), 0, 0, 7); c.stroke(); } }); hitReact(t, "strong"); flashActor(t, "#fff6a0", 400).catch(() => {}); elNum(t, tv(C, "dmg"), "bolt"); elPierce(C, t, EL_BOLT); }
        sparks(B, 10, EL_BOLT, 1); await wait(70 + rnd(0, 40)); }
      ring(F, { rgb: EL_BOLT, r1: 170, ms: 460, s: t.s }); await wait(300); fdim(0, 320).catch(() => {}); lean(WA(), 0, 160).catch(() => {}); await wait(360); } },
  ] });

// ───────── Terra: spires of rock erupt under up to three foes, HR + 15; Opportunity: one fewer action
def("el_terra", { status: "approved", who: "keren", boss: "ele", foes: 3, name: "Terra", icon: "ic_terra", tag: "Spell · 10 × T MP · up to three creatures on the ground · HR + 15 earth · Opportunity: one fewer action",
  intro: "Keren stamps and the ground answers: under each foe the earth trembles, then spires of jagged rock burst up and close around it. On an Opportunity the spires stay a moment longer, gripping the foe in stone (it loses an action next turn).",
  rules: "The ◆ beat is the first spires bursting (the game's damage numbers, one per target). The stone grip plays only with the Opportunity. Terra cannot target flying creatures (the game's target rule).",
  tune: [...EL_TGT(), TO("opp", "Opportunity: one fewer action", ["No", "Yes"], 0), T("cast", "Cast (ms)", 420, 200, 900, 20), T("tremble", "Ground trembles (ms)", 300, 100, 700, 10), T("gap", "Gap between foes (ms)", 90, 0, 300, 10), T("spire", "Spire height (%)", 100, 50, 180, 5), ...EL_DMG(20)],
  beats: [
    { name: "Stamp", note: "an earth ring, she stamps", run: async (C) => { const a = WA(); await elCast(C, EL_EARTH, ["Earth1", .3]); sfx("SE_footstamp2", .45); await squash(a, 1.08, .9, 120); squash(a, 1, 1, 200).catch(() => {}); ring(feet(a), { rgb: EL_EARTH, r1: 160, ms: 420, s: a.s }); } },
    { name: "Tremble", note: "the ground shakes and cracks under each foe", run: async (C) => { const list = elFoes(C); sfx("Earth2", .35); rumble(true, 3); for (const t of list) { crack(feet(t), t.s); dustBurst(feet(t), { n: 6, s: t.s }); } await wait(tv(C, "tremble")); } },
    { name: "Spires", gate: true, note: "rock spires burst up and close around each foe", run: async (C) => { const list = elFoes(C), G = tv(C, "gap"), H = tv(C, "spire") / 100, hold = elOpp(C) ? 1500 : 650;
      const jobs = list.map(async (t, i) => { await wait(i * G); const B = feet(t), Wd = wid(t) * .6, Hh = hgt(t) * .75 * H;
        if (i === 0) { markGate(); rumble(false); shake(10, 300); }
        sfx("Earth4", .3); sfx("Collapse1", .25); clip("086_earth_one_1", center(t), { scale: t.s * .9 }); const h = bbFx("mu_stomp", B, t, .7); tfStopAfter(h, 700, 200);
        elSpires(t, { Wd, Hh, hold });
        hitReact(t, "normal"); flashActor(t, "#d8a060", 280).catch(() => {}); elNum(t, tv(C, "dmg"), "earth"); dustBurst(B, { n: 12, s: t.s });
        toss("hit", B, (c) => { c.fillStyle = `rgb(${EL_EARTH_DK})`; c.fillRect(-4, -4, 8, 8); }, { n: 6, up: .45, spread: .3, life: 800 }); });
      await Promise.all(jobs); await wait(elOpp(C) ? 200 : 650); } },
    { name: "Stone grip (Opportunity)", note: "the spires hold: a grey flash, the foe strains against the stone", run: async (C) => { if (!elOpp(C)) { await wait(10); return; } const list = elFoes(C); sfx("Down2", .3);
      for (const t of list) { statusBeat(t); flashActor(t, "#a8a8a8", 500).catch(() => {}); bbShiver(t, 420).catch(() => {}); } await wait(1000); } },
  ] });

// ───────── Ventus: blades of wind at up to three foes, HR + 15; Opportunity: a Flying foe is forced to land
def("el_ventus", { status: "approved", who: "keren", boss: "ele", foes: 3, name: "Ventus", icon: "ic_ventus", tag: "Spell · 10 × T MP · up to three creatures · HR + 15 air · Opportunity: Flying foes land",
  intro: "Keren sweeps both arms and the wind answers: green crescent blades of air fly out, one for each target, and burst into gusts on the foes. On an Opportunity, a downdraft slams any flying foe onto the ground.",
  rules: "The ◆ beat is the first blade landing (the game's damage numbers, one per target). The downdraft plays only with the Opportunity, and only on flying foes.",
  tune: [...EL_TGT(), TO("opp", "Opportunity: Flying foes land", ["No", "Yes"], 0), TO("flyer", "Page: the first foe is flying", ["No", "Yes"], 1), T("cast", "Cast (ms)", 400, 200, 900, 20), T("fly", "Blade flight (ms)", 300, 150, 700, 10), T("gap", "Gap between blades (ms)", 90, 0, 300, 10), T("size", "Blade size (%)", 100, 50, 180, 5), ...EL_DMG(20)],
  beats: [
    ...ccSI("the first foe is flying", async (C) => { if (tv(C, "flyer") === 1) await liftTo(elFoe(), 110 * elFoe().s, 260); else await wait(10); }),
    { name: "Cast", note: "a wind ring at her feet, gusts gather", run: async (C) => { const a = WA(); await elCast(C, EL_AIR, ["Wind2", .3]); windWisps(center(a), { n: 8, r: 120 * a.s, rgb: EL_AIR, ms: 380 }); } },
    { name: "Blades", gate: true, note: "a crescent blade of air flies to each foe and bursts into a gust", run: async (C) => { const a = WA(), list = elFoes(C), F = tv(C, "fly"), G = tv(C, "gap"), S = tv(C, "size") / 100;
      sfx("Wind4", .35); lean(a, 10 * a.baseFlip, 120).catch(() => {});
      const jobs = list.map(async (t, i) => { await wait(i * G); sfx("Wind1", .25); const from = elHand(a), to = center(t), ang = Math.atan2(to.y - from.y, to.x - from.x);
        await fly(from, to, { ms: F, arc: 20 + i * 18, ease: EASE.in, draw: (c) => { c.rotate(ang + Math.PI / 2); c.globalCompositeOperation = "lighter";
          glow(c, 0, -40 * a.s * S, 46 * a.s * S, EL_AIR, .35); c.lineCap = "round"; for (const [k, al] of [[1, .3], [.6, .7], [.3, 1]]) { c.strokeStyle = `rgba(${al === 1 ? "240,255,248" : EL_AIR},${al})`; c.lineWidth = 16 * a.s * S * k; c.beginPath(); c.arc(0, 0, 58 * a.s * S, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); } } });
        if (i === 0) markGate();
        clip("091_wind_one_1", feet(t), { scale: t.s * .85 }); const h = elHitFx("mu_hit_air", to, t, .6); tfStopAfter(h, 500, 150); sfx("Wind7", .3);
        windWisps(to, { n: 10, r: 150 * t.s, rgb: EL_AIR, ms: 520 }); hitReact(t, "normal"); flashActor(t, "#c8ffe0", 260).catch(() => {}); elNum(t, tv(C, "dmg"), "air"); });
      await Promise.all(jobs); lean(a, 0, 160).catch(() => {}); await wait(360); } },
    { name: "Downdraft (Opportunity)", note: "a downdraft slams each flying foe to the ground", run: async (C) => { const t = elFoe(); if (!elOpp(C) || !((t.lift || 0) > 0)) { if ((t.lift || 0) > 0) await liftTo(t, 0, 300); await wait(10); return; }
      for (let i = 0; i < 10; i++) addP("hit", { x: OX(t) + rnd(-50, 50) * t.s, y: OY(t) - hgt(t) * 1.8 - (t.lift || 0), life: 360, draw: (c, p, u) => { const y = p.y + u * 220 * t.s; c.strokeStyle = `rgba(${EL_AIR},${.8 * (1 - u)})`; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x, y - 40 * t.s); c.lineTo(p.x, y); c.stroke(); } });
      sfx("Wind5", .35); await wait(160); sfx("SE_JUMPLANDA", .45); await liftTo(t, 0, 200, EASE.inCubic); ring(feet(t), { rgb: EL_AIR, r1: 150, ms: 520, s: t.s }); dustBurst(feet(t), { n: 14, s: t.s }); shake(10, 240); hitReact(t, "light"); await wait(420); } },
  ] });

// ───────── Vortex: a roaring gale wraps round Keren, +2 DEF against ranged attacks (scene)
def("el_vortex", { status: "approved", who: "keren", boss: "ele", foes: 1, name: "Vortex", icon: "ic_vortex", tag: "Spell · 10 MP · self · scene · +2 Defense against ranged attacks",
  intro: "A green cyclone spins up from Keren's feet and wraps around her: bands of wind circle her body and leaves whirl up through it. When the gale settles it keeps a faint spin. Optional page stand-in: an arrow flies at her and the cyclone flings it aside.",
  rules: "The ◆ beat is the cyclone at full spin: the game adds the +2 Defense against ranged attacks. Looks different from Wind Wall on purpose (a spin around her, not a wall in front).",
  tune: [T("cast", "Cast (ms)", 380, 200, 900, 20), T("spin", "Cyclone spins (ms)", 1100, 500, 2200, 20), T("size", "Cyclone size (%)", 100, 60, 180, 5), T("bands", "Wind bands", 4, 2, 7, 1), TO("arrow", "Page: an arrow is deflected", ["No", "Yes"], 1)],
  beats: [
    { name: "Cast", note: "a wind ring at her feet", run: async (C) => { await elCast(C, EL_AIR, ["Wind2", .3]); } },
    { name: "Cyclone", gate: true, note: "the cyclone spins up around her, bands of wind and leaves circle her", run: async (C) => { const a = WA(), S = tv(C, "spin"), k = tv(C, "size") / 100, F = feet(a), Hh = hgt(a);
      sfx("Wind3", .4); sfx("Wind6", .3); const h = bbFx("air_tornado", F, a, 1.25 * k, { rate: 1.1 }); tfStopAfter(h, S, 350);
      const nb = tv(C, "bands");
      for (const back of [1, 0]) addP(back ? "ground" : "hit", { x: F.x, y: F.y, life: S + 300, draw: (c, p, u) => { const ms = u * (S + 300), g = EASE.outCubic(Math.min(1, ms / 300)), f = ms > S ? 1 - (ms - S) / 300 : 1;
        c.lineCap = "round"; for (let i = 0; i < nb; i++) { const v = (i + .5) / nb, y = p.y - Hh * v * 1.05, r = (wid(a) * .55 + 18 * v) * k * g, ph = ms / 120 * (1 + i * .15) + i * 1.7;
          const a0 = back ? ph % (Math.PI * 2) : ph % (Math.PI * 2) + Math.PI; c.strokeStyle = `rgba(${EL_AIR},${(back ? .35 : .8) * f})`; c.lineWidth = (back ? 2 : 3.5) * a.s;
          c.beginPath(); c.ellipse(p.x, y, r, r * .28, 0, a0, a0 + Math.PI * .7); c.stroke(); } } });
      for (let i = 0; i < 9; i++) { const ph = rnd(0, 6), r0 = wid(a) * .5 * k, h0 = rnd(.1, .4);
        addP("hit", { x: F.x, y: F.y, life: S, draw: (c, p, u) => { const an = ph + u * 10, x = p.x + Math.cos(an) * r0 * (1 + u * .3), y = p.y - Hh * (h0 + u * .8) + Math.sin(an) * r0 * .28, fa = Math.sin(u * Math.PI);
          c.save(); c.translate(x, y); c.rotate(an * 2); c.fillStyle = `rgba(120,210,120,${fa})`; c.beginPath(); c.ellipse(0, 0, 6 * a.s, 2.6 * a.s, 0, 0, 7); c.fill(); c.restore(); } }); }
      await wait(280); markGate(); flashActor(a, "#c8ffe0", 320).catch(() => {}); sfx("Up1", .25); ring(F, { rgb: EL_AIR, r1: 140 * k, ms: 460, s: a.s });
      C.vortexEnd = S - 280; await wait(TF_PAGE && tv(C, "arrow") === 1 ? 120 : C.vortexEnd); } },
    ...ccSI("an arrow flies at Keren and the cyclone flings it aside", async (C) => { if (tv(C, "arrow") !== 1) { await wait(10); return; } const a = WA(), t = elFoe(), from = center(t), hit = { x: OX(a) + face(a) * wid(a) * .55, y: OY(a) - hgt(a) * .6 };
      sfx("crossbow", .35); await fly(from, hit, { ms: 300, arc: 14, ease: EASE.lin, draw: SHAPE.arrow(58) }); sfx("Evasion1", .35);
      await fly(hit, { x: hit.x + face(a) * 20, y: hit.y - 160 * a.s }, { ms: 300, arc: 0, spin: 1.2, ease: EASE.out, draw: SHAPE.arrow(58) }); gameNum(a, 0, { kind: "miss" }); await wait(Math.max(0, (C.vortexEnd || 600) - 720)); }),
  ] });

// ───────── Wind Wall: a standing wall of wind in front of Keren, +2 DEF against ranged attacks (scene)
def("el_windwall", { status: "approved", who: "keren", boss: "ele", foes: 1, name: "Wind Wall", icon: "ic_wind-wall", tag: "Spell · 10 MP · self · scene · +2 Defense against ranged attacks",
  intro: "Keren draws a line in the air in front of her and a curtain of wind rises along it: a pale green wall of streaming gusts between her and the enemy. Optional page stand-in: an arrow hits the wall, loses its speed and drops.",
  rules: "The ◆ beat is the wall standing at full height: the game adds the +2 Defense against ranged attacks. Looks different from Vortex on purpose (a wall in front, not a spin around her).",
  tune: [T("cast", "Cast (ms)", 360, 200, 900, 20), T("rise", "Wall rises (ms)", 320, 120, 700, 10), T("hold", "Wall stands (ms)", 900, 400, 2000, 20), T("height", "Wall height (%)", 100, 60, 160, 5), T("dist", "Distance in front of her (px)", 90, 40, 200, 5), TO("arrow", "Page: an arrow hits the wall", ["No", "Yes"], 1)],
  beats: [
    { name: "Cast", note: "a wind ring, she sweeps a line in the air", run: async (C) => { const a = WA(); await elCast(C, EL_AIR, ["Wind2", .3]); lean(a, 8 * a.baseFlip, 160).catch(() => {}); sfx("Wind1", .3); } },
    { name: "Wall", gate: true, note: "a curtain of wind rises in front of her", run: async (C) => { const a = WA(), R = tv(C, "rise"), Hd = tv(C, "hold"), Tot = R + Hd + 320, x0 = OX(a) + face(a) * tv(C, "dist") * a.s, y0 = OY(a), Hh = hgt(a) * 1.25 * tv(C, "height") / 100, half = 130 * a.s, th = 26 * a.s;
      sfx("Wind3", .4); sfx("Wind6", .25); clip("092_wind_one_2", { x: x0, y: y0 - Hh * .45 }, { scale: a.s * .9 });
      const streaks = Array.from({ length: 46 }, () => ({ v: rnd(-1, 1), ph: rnd(0, 1), sp: rnd(.9, 1.6), len: rnd(.18, .35) }));
      addP("hit", { x: x0, y: y0, life: Tot, draw: (c, p, u) => { const ms = u * Tot, g = EASE.outCubic(Math.min(1, ms / R)), f = ms > R + Hd ? 1 - (ms - R - Hd) / 320 : 1, top = Hh * g;
        const gr = c.createLinearGradient(0, p.y - top, 0, p.y); gr.addColorStop(0, `rgba(${EL_AIR},0)`); gr.addColorStop(.5, `rgba(${EL_AIR},${.24 * f})`); gr.addColorStop(1, `rgba(${EL_AIR},${.45 * f})`);
        c.fillStyle = gr; c.beginPath(); c.moveTo(p.x - th, p.y - half * .35); c.lineTo(p.x + th, p.y + half * .35); c.lineTo(p.x + th, p.y + half * .35 - top); c.lineTo(p.x - th, p.y - half * .35 - top); c.closePath(); c.fill();
        c.lineCap = "round"; for (const s of streaks) { const yy = ((ms / 1000 * s.sp + s.ph) % 1), bx = p.x + s.v * th + Math.sin(ms / 90 + s.ph * 9) * 3, by = p.y + s.v * half * .35 - yy * top;
          c.strokeStyle = `rgba(${s.v > .3 ? "240,255,248" : EL_AIR},${.75 * f * Math.sin(yy * Math.PI)})`; c.lineWidth = 3 * a.s; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + Math.sin(ms / 120 + s.ph * 5) * 6, by - top * s.len * .5); c.stroke(); }
        c.strokeStyle = `rgba(${EL_AIR},${.7 * f})`; c.lineWidth = 2; c.beginPath(); c.ellipse(p.x, p.y, th * 1.3, half * .4, 0, 0, Math.PI * 2); c.stroke(); } });
      dustBurst({ x: x0, y: y0 }, { n: 10, s: a.s, rgb: "200,235,210" });
      await wait(R); markGate(); flashActor(a, "#c8ffe0", 300).catch(() => {}); sfx("Up1", .25); lean(a, 0, 160).catch(() => {});
      C.wall = { x: x0, y: y0 - Hh * .5 }; C.wallEnd = Hd + 320; await wait(TF_PAGE && tv(C, "arrow") === 1 ? 80 : Hd + 320); } },
    ...ccSI("an arrow hits the wall, loses its speed and drops", async (C) => { if (tv(C, "arrow") !== 1) { await wait(10); return; } const a = WA(), t = elFoe(), w = C.wall || center(a);
      sfx("crossbow", .35); await fly(center(t), w, { ms: 300, arc: 14, ease: EASE.lin, draw: SHAPE.arrow(58) }); sfx("Wind7", .3); windWisps(w, { n: 6, r: 60 * a.s, rgb: EL_AIR, ms: 300 });
      await fly(w, { x: w.x - face(a) * 18, y: OY(a) + 10 }, { ms: 380, arc: 0, spin: .6, ease: EASE.in, draw: SHAPE.arrow(58) }); gameNum(a, 0, { kind: "miss" }); await wait(Math.max(0, (C.wallEnd || 800) - 760)); }),
  ] });

// ───────── Soaring Strike: the wind carries a free melee attack across the field (ONE animation: the attack's own run-up is replaced)
def("el_soar", { status: "approved", who: "keren", boss: "ele", foes: 1, name: "Soaring Strike", icon: "ic_soaring-strike", tag: "Spell · 10 MP · a free attack with a melee weapon · reaches anyone · brawling / spear +5 · a Flying foe hit lands",
  intro: "Wind gathers under Keren's feet; she crouches, and a gust launches her into a high leap. She rushes across the field in one big jump arc (speed lines, afterimages), flips in mid-air, dives on the foe from above and strikes, her weapon trailing a green wind crescent. If the foe was flying and the blow lands, the gust drives it into the ground. Then she drops down and floats back.",
  rules: "One attack = one run-up: this replaces the weapon's normal attack animation (same rule as the core martial takeovers). The ◆ beat is the blow: hit, critical or MISS are the game's roll. Brawling or spear: +5 damage (in the number). The landing cue plays only on a flying foe that was hit.",
  tune: [TO("wpn", "Weapon (the game reads the swung weapon)", BB_MELEE.map((w) => w.name), 0), TO("res", "Result", RES_ONE, 0), TO("flyer", "Page: the foe is flying", ["No", "Yes"], 0),
    T("cast", "Gust gathers (ms)", 380, 200, 900, 20), T("crouch", "Crouch (ms)", 150, 60, 400, 10), T("glide", "Jump arc rush (ms)", 560, 300, 1000, 10), T("lift", "Jump arc height (px)", 190, 80, 320, 5), T("flips", "Mid-air flips", 1, 1, 3, 1), T("flipMs", "Flip time (ms)", 380, 200, 900, 10), T("dmg", "Page number (+5 with a spear)", 18, 5, 60, 1)],
  beats: [
    ...ccSI("the foe is flying", async (C) => { if (tv(C, "flyer") === 1) await liftTo(elFoe(), 110 * elFoe().s, 260); else await wait(10); }),
    { name: "Gust", note: "a wind ring gathers, she crouches into the jump", run: async (C) => { const a = WA(); await elCast(C, EL_AIR, ["Wind2", .3], { k: .8 });
      windWisps(feet(a), { n: 10, r: 110 * a.s, rgb: EL_AIR, ms: 300 }); await squash(a, 1.12, .82, tv(C, "crouch")); } },
    { name: "Jump arc rush", note: "the gust launches her: one high jump arc across the field, diving on the foe", run: async (C) => { const a = WA(), t = elFoe(), p = front(t, 92), L = tv(C, "glide");
      const H = tv(C, "lift") * a.s, land = (t.lift || 0) * .9, up = L * .45;
      sfx("SE_BTL_HighJump", .4); sfx("DashA", .45); sfx("Wind4", .3); squash(a, .88, 1.16, 120).then(() => squash(a, 1, 1, 220)).catch(() => {});
      dustBurst(feet(a), { n: 12, s: a.s, rgb: "200,235,210" }); ring(feet(a), { rgb: EL_AIR, r1: 120, ms: 420, s: a.s });
      speedLines(true, { angle: Math.atan2(p.y - OY(a), p.x - OX(a)), color: EL_AIR, alpha: .35 });
      // r3: forward somersault(s) through the rise and apex, then she levels out into the dive
      const nF = tv(C, "flips"), fMs = Math.min(tv(C, "flipMs") * nF, L * .75);
      (async () => { await wait(30); sfx("Wind3", .3); await lean(a, 360 * nF * a.baseFlip, fMs, EASE.sine); a.rot = 0; setPos(a, a.dx, a.dy); lean(a, 16 * a.baseFlip, 120).catch(() => {}); })().catch(() => {});
      (async () => { await liftTo(a, H + land * .5, up, EASE.outCubic); await liftTo(a, land + 20 * a.s, L - up, EASE.inCubic); })().catch(() => {});
      for (let i = 0; i < 6; i++) windWisps({ x: lerp(OX(a), p.x, i / 6), y: lerp(OY(a), p.y, i / 6) - Math.sin(i / 6 * Math.PI) * H }, { n: 2, r: 40 * a.s, rgb: EL_AIR, ms: 360 });
      await trailMove(a, p.x, p.y, L); speedLines(false); } },
    { name: "Strike", gate: true, note: "the blow from the air with a green wind crescent", run: async (C) => { const a = WA(), t = elFoe(), w = bbMelee(C), [r] = bbResults(C, [t], false), c0 = center(t);
      await lean(a, -12 * a.baseFlip, 80); sfx(w.swing, .4); sfx("Wind7", .3); lean(a, 18 * a.baseFlip, 90).catch(() => {});
      crescent({ x: c0.x + face(a) * 10, y: c0.y - 10 }, { ang: face(a) > 0 ? -.6 : .6 + Math.PI, len: 190 * a.s, w: 26 * a.s, rgb: EL_AIR, ms: 280 });
      markGate(); const dmg = tv(C, "dmg") + (w.thrust ? 5 : 0); if (TF_PAGE) bbLand(t, r, w, dmg, { tier: "strong" }); else bbLand(t, r, w, null, { tier: "strong" });
      if (r.hit) { const h = elHitFx("mu_hit_air", c0, t, .7); tfStopAfter(h, 500, 150); windWisps(c0, { n: 10, r: 130 * t.s, rgb: EL_AIR, ms: 420 }); shake(r.crit ? 12 : 7, 260); }
      C.hit = r.hit; await wait(260); } },
    { name: "Driven down (flying foe hit)", note: "the gust drives a flying foe into the ground", run: async (C) => { const t = elFoe(); if (!C.hit || !((t.lift || 0) > 0)) { if ((t.lift || 0) > 0 && TF_PAGE) await liftTo(t, 0, 300); await wait(10); return; }
      sfx("Wind5", .35); await wait(80); sfx("SE_JUMPLANDA", .45); await liftTo(t, 0, 180, EASE.inCubic); ring(feet(t), { rgb: EL_AIR, r1: 150, ms: 520, s: t.s }); dustBurst(feet(t), { n: 14, s: t.s }); shake(10, 240); await wait(260); } },
    { name: "Float back", note: "she floats back home on the wind", run: async (C) => { const a = WA(); lean(a, 0, 140).catch(() => {}); sfx("Wind1", .2); liftTo(a, 0, 520).catch(() => {}); await backHome(a, { quiet: true }); await wait(240); } },
  ] });
