// ═════════ Arcanist + Darkblade (core rulebook) — Bind and Summon, Shadow Strike. Loads after head.js. HOST-NEUTRAL (move-engine).
// ar* = Arcanist (Hina), dk* = Darkblade (Zarg). No floating text, no cut-ins: numbers and status icons are the game's own.
// Bind and Summon is GENERIC: any Arcanum, no creature art. The Arcanum's element family picks the palette and the pixelfx
// burst (sym_pulse_elements_<el> / sym_shield_<el>, the Symbolist exports already on Forge). Hina's own Wandering Flame
// summon ("Bind and Summon (variant)", old anim-studio script) stays hers; this is the class-sheet / world master move.
// Shadow Strike is a STRIKE takeover (core-martial rule: one run-up, the move replaces the weapon's attack animation).
// Heartbreaker (same class, Heroic) owns crimson + heartbeats; Shadow Strike is violet-black shadow so the two never read alike.

// ── Arcanist palette: [label, element key for the sym_* clips ("" = plain), main rgb, light rgb]
const AR_FAM = [
  ["Fire", "fire", "255,120,50", "255,210,140"], ["Ice", "ice", "120,200,255", "220,245,255"], ["Bolt", "bolt", "255,224,90", "255,250,200"],
  ["Earth", "earth", "200,150,90", "240,215,170"], ["Air", "air", "120,240,180", "215,255,235"], ["Light", "light", "255,232,150", "255,255,235"],
  ["Dark", "dark", "150,90,255", "215,190,255"], ["Poison / nature", "poison", "150,220,90", "225,255,190"], ["Arcane (no element)", "", "130,140,255", "220,225,255"],
];
// the game's take (play_animation variant JSON): { el: "fire"|"ice"|…|"" } (the Arcanum's element family)
const AR_GV = (() => { if (TF_PAGE) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const arFam = (C) => { if (AR_GV && AR_GV.el != null) { const f = AR_FAM.find((x) => x[1] === AR_GV.el); if (f) return f; } return AR_FAM[tv(C, "el")] || AR_FAM[8]; };
const arPx = (kind, el) => (kind === "pulse" ? (el ? "sym_pulse_elements_" + el : "sym_pulse_elements") : el ? "sym_shield_" + el : "aeg_shield");

// the binding circle on the ground: two counter-turning rings, eight rune ticks, a soft fill (perspective-squashed)
function arCircle(a, ms, rgb, lite, k = 1) { const f = feet(a), R = 120 * a.s * k;
  addP("field", { x: f.x, y: f.y, life: ms, draw: (c, p, u) => { const open = EASE.outCubic(Math.min(1, u * 5)), fade = u > .82 ? (1 - u) / .18 : 1, r = R * open, sp = u * ms / 1000;
    c.save(); c.translate(p.x, p.y); c.scale(1, .32); c.globalAlpha = fade;
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(${lite},.35)`); g.addColorStop(.7, `rgba(${rgb},.18)`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = `rgba(${rgb},.95)`; c.lineWidth = 7; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); c.strokeStyle = `rgba(255,255,255,.55)`; c.lineWidth = 2; c.stroke();
    c.strokeStyle = `rgba(${lite},.9)`; c.lineWidth = 2.5; c.beginPath(); c.arc(0, 0, r * .78, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 8; i++) { const an = sp * 1.4 + i * Math.PI / 4; c.save(); c.rotate(an); c.fillStyle = `rgba(${lite},.95)`; c.fillRect(r * .8, -4, r * .16, 8); c.restore(); }
    for (let i = 0; i < 3; i++) { const an = -sp * 2.1 + i * Math.PI * 2 / 3; c.beginPath(); c.moveTo(Math.cos(an) * r * .78, Math.sin(an) * r * .78); c.lineTo(Math.cos(an + 2.1) * r * .78, Math.sin(an + 2.1) * r * .78); c.strokeStyle = `rgba(${rgb},.7)`; c.lineWidth = 2; c.stroke(); }
    c.restore(); } });
}
// the Arcanum's presence: a big soft mass of light high above, two burning "eyes" of light, motes falling off it
function arPresence(a, ms, rgb, lite, C, { from = 1.9, to = 1.05 } = {}) { const x = OX(a), y0 = OY(a) - hgt(a) * from, y1 = OY(a) - hgt(a) * to, S = 95 * a.s * tv(C, "size") / 100;
  C.pres = { x, y: y0 };
  addP("hit", { x, y: y0, life: ms, draw: (c, p, u) => { const g = EASE.sine(Math.min(1, u / .8)), y = lerp(y0, y1, g), a2 = Math.min(1, u * 4), s = S * (1 - .55 * g); C.pres = { x, y, s };
    glow(c, x, y, s * 1.6, rgb, .5 * a2); glow(c, x, y, s * .85, lite, .75 * a2); glow(c, x, y, s * .35, "255,255,255", .9 * a2);
    for (let i = 0; i < 6; i++) { const an = u * 6 + i * Math.PI / 3, rr = s * (.9 + .15 * Math.sin(u * 20 + i)); glow(c, x + Math.cos(an) * rr, y + Math.sin(an) * rr * .55, s * .16, rgb, .7 * a2); }
    const ey = y - s * .12; for (const sx of [-1, 1]) { c.fillStyle = `rgba(255,255,255,${a2 * (.6 + .4 * Math.sin(u * 30))})`; c.beginPath(); c.ellipse(x + sx * s * .2, ey, s * .07, s * .03, 0, 0, Math.PI * 2); c.fill(); } } });
  for (let i = 0; i < nP(C, 16); i++) { const d = rnd(0, ms * .8); (async () => { await wait(d); const P = C.pres || { x, y: y0, s: S };
    addP("hit", { x: P.x + rnd(-.6, .6) * (P.s || S), y: P.y + rnd(-.3, .3) * (P.s || S), vy: rnd(.06, .16), life: rnd(500, 900), r: rnd(3, 6) * a.s, draw: (c, p, u) => glow(c, p.x, p.y, p.r * 3, rgb, .9 * (1 - u)) }); })().catch(() => {}); }
}

def("ar_bind", { status: "approved", who: "hina", boss: "arc", foes: 1, name: "Bind and Summon", icon: "ic_bind-and-summon", tag: "Arcanum · 40 MP · summon an Arcanum and merge with it",
  intro: "Hina calls a bound Arcanum. A binding circle opens at her feet, the Arcanum's presence (a great mass of its element's light, two burning eyes, no body) descends out of the sky, and sinks into her. A burst of its element and its aura stay on her as she merges. One move for every Arcanum: its element picks the colours and the burst.",
  rules: "The ◆ beat is the merge, where the game starts the Merge effect. The aura shown after it is only the move's last beat; the merge itself lasts until Dismiss.",
  tune: [TO("el", "The Arcanum's element", AR_FAM.map((f) => f[0]), 0), T("dim", "Scene dim (%)", 45, 0, 80, 5), T("call", "Circle opens (ms)", 520, 250, 1000, 10),
    T("desc", "Descent (ms)", 1100, 600, 2000, 20), T("size", "Presence size (%)", 100, 60, 160, 5), T("aura", "Aura after the merge (ms)", 900, 300, 1800, 20), T("shk", "Shake on the merge (px)", 6, 0, 18, 1), TP()],
  beats: [
    { name: "Call", note: "dim, the binding circle opens at Hina's feet", run: async (C) => { const a = WA(), [, , rgb, lite] = arFam(C);
      C.tot = tv(C, "call") + tv(C, "desc") + 900;
      fdim(tv(C, "dim") / 100, 360, "#06040e").catch(() => {}); sfx("Magic2", .32); sfx("Skill3", .22);
      lean(a, -6 * a.baseFlip, 260).catch(() => {}); liftTo(a, 6 * a.s, 300).catch(() => {}); flashActor(a, "#" + lite.split(",").map((x) => (+x).toString(16).padStart(2, "0")).join(""), 300).catch(() => {});
      arCircle(a, C.tot, rgb, lite); const h = bbFx("sym_bind_indigo", feet(a), a, 1.05, { rate: 1.2 }); tfStopAfter(h, 900, 260);
      ring(feet(a), { rgb, r0: 20, r1: 190, ms: 520, w: 5, s: a.s, sy: .32 }); await wait(tv(C, "call")); } },
    { name: "Descent", note: "the Arcanum's presence comes down out of the sky", run: async (C) => { const a = WA(), [, , rgb, lite] = arFam(C), D = tv(C, "desc");
      sfx("Up4", .3); sfx("Monster2", .16); shake(2, D).catch(() => {});
      arPresence(a, D + 260, rgb, lite, C);
      // a column of light joins sky and circle while it comes down
      const x = OX(a), top = OY(a) - hgt(a) * 2.2, bot = OY(a);
      addP("field", { x, y: bot, life: D + 260, draw: (c, p, u) => { const k = Math.sin(Math.min(1, u * 1.2) * Math.PI) * .45, w = 46 * a.s;
        const g = c.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(.5, `rgba(${lite},${k})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - w, top, w * 2, bot - top); } });
      await wait(D * .55); sfx("Wind2", .18); twinkles(tfHead(a), { n: nP(C, 8), r: 90 * a.s, rgb: lite }); await wait(D * .45); } },
    { name: "Merge", gate: true, note: "it sinks into Hina: flash, the element burst, a shockwave", run: async (C) => { const a = WA(), [, el, rgb, lite] = arFam(C);
      markGate(); sfx("Powerup", .4); sfx("Saint2", .22); flash("#fff", .3, 25, 200).catch(() => {}); shake(tv(C, "shk"), 320).catch(() => {});
      flashActor(a, "#ffffff", 420).catch(() => {}); squash(a, 1.08, .92, 80).then(() => squash(a, 1, 1, 260)).catch(() => {});
      const c0 = tfMid(a); tfStopAfter(bbFx(arPx("pulse", el), c0, a, 1.25), 1100, 300); tfStopAfter(bbFx(arPx("shield", el), feet(a), a, 1.2), 1000, 300);
      ring(feet(a), { rgb: lite, r0: 30, r1: 230, ms: 560, w: 7, s: a.s, sy: .32 }); ring(c0, { rgb, r0: 20, r1: 150, ms: 460, w: 4, s: a.s, layer: "hit" });
      impactRays(c0, nP(C, 12), 10, 170 * a.s, 380, lite); await wait(360); } },
    { name: "Aura", note: "the Arcanum's aura rises off her, the dim lifts", run: async (C) => { const a = WA(), [, , rgb, lite] = arFam(C), A = tv(C, "aura");
      liftTo(a, 0, 300).catch(() => {}); lean(a, 0, 200).catch(() => {}); fdim(0, A, "#06040e").catch(() => {});
      for (let i = 0; i < nP(C, 22); i++) { const d = rnd(0, A * .7); (async () => { await wait(d);
        addP("hit", { x: OX(a) + rnd(-.38, .38) * wid(a), y: OY(a) - rnd(0, .5) * hgt(a), vy: rnd(-.22, -.1), vx: rnd(-.03, .03), life: rnd(600, 1000), r: rnd(3, 6) * a.s, draw: (c, p, u) => { glow(c, p.x, p.y, p.r * 3.2, rgb, .85 * (1 - u)); glow(c, p.x, p.y, p.r, lite, 1 - u); } }); })().catch(() => {}); }
      addP("ground", { x: OX(a), y: OY(a), life: A, draw: (c, p, u) => { const k = Math.sin(u * Math.PI); glow(c, p.x, p.y - hgt(a) * .45, 80 * a.s, rgb, .4 * k); } });
      await wait(A); } },
  ] });

// ═════════ Shadow Strike (Darkblade): roll Might, lose that much HP, then a free attack: on a hit, + SL + the Might roll damage.
const DK_VIO = "150,80,255", DK_INK = "40,10,70", DK_LITE = "210,180,255", DK_BLOOD = "170,20,60";
const DK_MISS = ["Hit", "Critical", "Miss"];
def("dk_shadow", { status: "approved", who: "zarg", boss: "dkb", foes: 1, name: "Shadow Strike", icon: "ic_shadow-strike", tag: "Strike · replaces the attack · pay HP (the Might roll) for extra damage",
  intro: "Zarg pays in blood: a dark red mist bursts off him and turns to shadow, and the shadow coils round his weapon. One run-up, one heavy shadow blow that erupts in darkness on the foe. The HP is paid before the attack is rolled, so a miss still costs it: the shadow-wreathed swing goes wide.",
  rules: "Like every strike takeover it replaces the weapon's attack animation and keeps the weapon's own hit clip and sound. The ◆ beat is the hit. HP lost (the Might roll) and the extra damage are the game's own numbers, shown here as stand-ins.",
  tune: [TW_M(), TO("res", "Result", DK_MISS, 0), T("might", "Might roll (HP lost, example)", 7, 1, 12, 1), T("sl", "Skill level", 3, 1, 5, 1), T("dim", "Scene dim (%)", 40, 0, 80, 5),
    T("coil", "Shadow coils the weapon (ms)", 520, 250, 1000, 10), T("run", "Run-up (ms)", 320, 200, 600, 10), T("size", "Eruption size (%)", 100, 60, 170, 5), T("stop", "Freeze on the hit (ms)", 150, 0, 400, 10), T("shk", "Shake (px)", 12, 0, 26, 1), T("dmg", "Weapon damage, example", 16, 5, 60, 1), TP()],
  beats: [
    { name: "Blood price", note: "a red mist bursts off Zarg and darkens to shadow", run: async (C) => { const a = WA(), t = ORC; C.r = bbResults(C, [t])[0];
      fdim(tv(C, "dim") / 100, 300, "#0a0412").catch(() => {}); const ch = { x: OX(a), y: OY(a) - hgt(a) * .55 };
      lean(a, -8 * a.baseFlip, 200).catch(() => {}); squash(a, 1.04, .95, 120).catch(() => {}); sfx("Darkness2", .32); sfx("SE_BTL_HitBlowS", .25);
      flashActor(a, "#c0204a", 320).catch(() => {}); hitReact(a, "light");
      for (let i = 0; i < nP(C, 26); i++) { const an = rnd(0, Math.PI * 2), sp = rnd(.12, .34);
        addP("hit", { x: ch.x + rnd(-.2, .2) * wid(a), y: ch.y + rnd(-.25, .25) * hgt(a), vx: Math.cos(an) * sp, vy: Math.sin(an) * sp * .6 - .05, drag: .975, life: rnd(600, 950), r: rnd(5, 10) * a.s,
          draw: (c, p, u) => { const col = u < .45 ? DK_BLOOD : DK_VIO; glow(c, p.x, p.y, p.r * (2 + u * 2), col, .75 * (1 - u)); } }); }
      if (TF_PAGE && !BB_PLAN) gameNum(a, tv(C, "might"), { kind: "spend" });   // the game shows its own HP cost
      await wait(380); } },
    { name: "Shadow coils", note: "the shadow wraps the weapon, a violet glint", run: async (C) => { const a = WA(), L = tv(C, "coil"), hd = hand(a);
      sfx("Darkness4", .3); const au = bbFx("dark_aura", feet(a), a, 1.05, { rate: 1.1 }); C.aura = au;
      for (let i = 0; i < nP(C, 3) + 1; i++) homing("hit", { x: OX(a) + rnd(-50, 50) * a.s, y: OY(a) - hgt(a) * rnd(.2, .7) }, weaponTip(a), DK_VIO, { ms: L * .8 - i * 40, arc: 40 + i * 20, r: 6 * a.s });
      addP("hit", { x: hd.x, y: hd.y, life: L + 200, draw: (c, p, u) => { const tp = weaponTip(a), k = Math.min(1, u * 1.6); for (let i = 0; i < 5; i++) { const v = i / 4; glow(c, lerp(hand(a).x, tp.x, v) + Math.sin(u * 30 + i) * 4, lerp(hand(a).y, tp.y, v), 16 * a.s * k, DK_VIO, .55 * k); } } });
      await wait(L * .8); edgeGlint(a, { ms: 320, rgb: DK_LITE }); sfx("Sword4", .25); await wait(L * .2); } },
    { name: "One run-up", run: async (C) => { const a = WA(), t = ORC; sfx("DashA", .4); dustBurst(feet(a), { n: 8, s: a.s * .8 }); const f = front(t, 92);
      if (C.aura) { C.aura.stop(200); C.aura = null; } await trailMove(a, f.x, f.y, tv(C, "run")); } },
    { name: "Shadow blow", gate: true, note: "the weapon's own hit, a dark crescent, darkness erupts", run: async (C) => { const a = WA(), t = ORC, w = bbMelee(C), c = center(t), z = tv(C, "size") / 100;
      await lean(a, -16 * a.baseFlip, 100); sfx(w.swing, .35); sfx("Slash5", .35); await lean(a, 22 * a.baseFlip, 80);
      if (!C.r.hit) { tfStopAfter(bbFx("dark_crescent", { x: c.x - face(t) * 40, y: c.y - hgt(t) * .2 }, t, .9), 400, 120); markGate(); bbLand(t, C.r, w, 0); await wait(420); lean(a, 0, 120).catch(() => {}); return; }
      tfStopAfter(bbFx("dark_crescent", { x: c.x, y: c.y + hgt(t) * .3 }, t, 1.15), 480, 120); slashSheet(c, -.6, { L: hgt(t) * 1.05, w: 30 * t.s, rgb: DK_VIO, ms: 340 }); markGate();
      const extra = tv(C, "sl") + tv(C, "might"); bbLand(t, C.r, w, TF_PAGE && !BB_PLAN ? tv(C, "dmg") + extra : null, { tier: "strong" });
      sfx("Darkness5", .42); sfx("SE_BTL_HitBlowL", .35); flash("#7a3cff", .16, 25, 200).catch(() => {}); shake(tv(C, "shk"), 360).catch(() => {});
      tfStopAfter(bbFx("dark_eruption", feet(t), t, 1.5 * z, { rate: 1.15 }), 1300, 300); sparks(c, nP(C, 16), DK_LITE, 1.1); impactRays(c, nP(C, 14), 14, 220 * t.s, 340, DK_VIO);
      if (TF_PAGE && !BB_PLAN) npcBar(t, 240, 240 - tv(C, "dmg") - extra, 240); await hitstop(tv(C, "stop")); await wait(560); lean(a, 0, 120).catch(() => {}); } },
    { name: "Back", run: async (C) => { fdim(0, 360).catch(() => {}); await backHome(WA(), { quiet: true }); await wait(300); } },
  ] });
