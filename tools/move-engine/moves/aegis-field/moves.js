// ═════════ Aegis Field (spell granted by the Shield of Egis) — mockup r1, Epic budget. Loads after core-martial head + takeover.
// Concept (user 2026-12-11): a magical sigil of light engulfs the battlefield while angelic feathers flutter down.
// Every creature in the scene is warded, friend and foe. No floating text.
// r2 (user: "update the epicness up even more"): an original shield guardian (ChatGPT art, Alexander-INSPIRED, own design) descends FF-summon style.
// Game port: the guardian is three sprite props (constant filters, cross-faded); the floor sigil a ground particle (recorded state).
// Art: aeg_sigil = ChatGPT-painted top-down sigil (additive, laid on the floor in perspective);
// pixelfx: aeg_circle (arcane/magic-circle-cast), aeg_pillar (holy/holy-pillar), aeg_godrays (weather/god-rays, front + light only),
// aeg_feathers_a / _b (fu/aegis-feathers, new; two seeds, 420x200 art tiles), aeg_featherburst (holy/feather-burst), aeg_shield (holy/divine-shield); light palette.
Object.assign(GROUPS, { aeg: "Shield of Egis · spell" });
const AEG_GOLD = "255,214,120", AEG_WHITE = "255,250,235", AEG_SKY = "190,215,255";
// game port (r2 approved 12-11): one file for page + game. In the game, state that particles read at playback is recorded (meRec:
// writes outside tweens become timed steps), the sigil image comes through the prop loader, and every filter is a constant (baked once).
const AEG_GAME = typeof TARGETS !== "undefined" && typeof meRec === "function";
const AEG_REC = AEG_GAME ? meRec : (o) => o;
const AEG_IMG = (() => { if (AEG_GAME || typeof Image === "undefined" || !M.sprites.aeg_sigil) return null; const i = new Image(); i.src = M.sprites.aeg_sigil; return i; })();
// the floor light: the page draws it on its ground canvas (over the dim); the game's ground layer sits UNDER the dim, so there it is the field layer (still under the battlers)
const AEG_FLOOR = AEG_GAME ? "field" : "ground";
const aegImg = () => AEG_GAME ? ME_PIMG.get(M.sprites.aeg_sigil) : AEG_IMG;
// a pixelfx clip sized by a pixel height (not by a battler)
const aegFx = (key, pt, h) => pxfx(key, pt, h);
// cinematic letterbox bars: a screen-layer particle reading C.bar.k (0..1)
function aegBars(C, on, ms = 380) { if (on) { C.bar = Object.assign(AEG_REC({}), { k: 0, on: true });
    addP("screen", { x: 0, y: 0, life: 1e9, update: (p) => { if (!C.bar.on) p.dead = true; }, comp: "source-over", draw: (c, p) => { const b = C.bar; if (!b.on) { p.t = p.life; return; } const h = H * tv(C, "bars") / 100 * b.k; if (h <= 0) return;
      c.fillStyle = "#000"; c.fillRect(-W, -4, W * 3, h + 4); c.fillRect(-W, H - h, W * 3, h + 4); } });
    return tween(ms, EASE.outCubic, (t) => { C.bar.k = t; }); }
  if (!C.bar) return Promise.resolve(); return tween(ms, EASE.sine, (t) => { C.bar.k = 1 - t; }).then(() => { C.bar.on = false; }); }
// every creature in the scene: the game passes them all as targets (targeting mode "all"); the page lists the stage
// stop a clip handle after `at` ms with a fade (same as core-heroic bbStopAfter)
const aegStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };
const aegAll = () => { const out = []; for (let i = 0; i < 12; i++) { const t = moveTarget(i); if (t && !out.includes(t)) out.push(t); } return out.length ? out : [WA()]; };
// the sigil, drawn into a square offscreen canvas: a sweep that draws it in, a slow turn, a breathing pulse
function aegSigilFrame(cv, img, { sweep = 1, rot = 0, a = 1, pulse = 0 }) { const S = cv.width, c = cv.getContext("2d"); c.clearRect(0, 0, S, S); if (!img || img.complete === false || a <= 0) return;
  c.save(); c.globalAlpha = a; c.translate(S / 2, S / 2);
  if (sweep < 1) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, S, -Math.PI / 2, -Math.PI / 2 + sweep * Math.PI * 2); c.closePath(); c.clip(); }
  c.rotate(rot); c.drawImage(img, -S / 2, -S / 2, S, S);
  if (pulse > 0) { c.globalCompositeOperation = "lighter"; c.globalAlpha = a * pulse; c.drawImage(img, -S / 2, -S / 2, S, S); }
  c.restore();
  // the leading edge of the draw-in: a bright spoke
  if (sweep > 0 && sweep < 1) { const an = -Math.PI / 2 + sweep * Math.PI * 2; c.save(); c.globalCompositeOperation = "lighter"; c.translate(S / 2, S / 2);
    const g = c.createLinearGradient(0, 0, Math.cos(an) * S / 2, Math.sin(an) * S / 2); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(.6, `rgba(${AEG_WHITE},${.7 * a})`); g.addColorStop(1, `rgba(${AEG_GOLD},${.2 * a})`);
    c.strokeStyle = g; c.lineWidth = S * .012; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(an) * S / 2, Math.sin(an) * S / 2); c.stroke(); c.restore(); } }
// lay a square canvas on the floor around (cx, cy), half-width R: row strips squashed by sy, each scaled by the depth at its row
function aegFloor(c, cv, cx, cy, R, sy) { const S = cv.width, N = 48, s0 = tokenScaleAt(cy), prev = c.globalCompositeOperation; c.globalCompositeOperation = "lighter";
  for (let i = 0; i < N; i++) { const v0 = i / N, v1 = (i + 1) / N, y0 = cy + (v0 - .5) * 2 * R * sy, y1 = cy + (v1 - .5) * 2 * R * sy, k = tokenScaleAt((y0 + y1) / 2) / s0, w = 2 * R * k;
    c.drawImage(cv, 0, v0 * S, S, S / N + .5, cx - w / 2, y0, w, y1 - y0 + .6); }
  c.globalCompositeOperation = prev; }

def("aegis", { status: "approved", changes: [{ id: "r2-guardian", re: "I like it, keep, Can you update the epicness up even more, use chat gpt generate work flow to generate an Final Fantasy Alexander inspired summoned monster sprite, and we will make this sprite pops up during the field like a FF-Style summoned animation, this sprite should be Alexander inspired but use a Shield motif and design", text: "Everything from round 1 is kept. New beat after the sigil: letterbox bars, a deeper dim, and an original shield guardian (ChatGPT art: a white-marble and gold fortress knight with a chest shield, a planted tower shield and a halo of floating shields) comes down in a column of light behind the battlers, as a white silhouette that cools into its colours, then hovers. Its flare (white flash, a gold shockwave over the floor) now starts the wards. At the end it rises away into light and feathers. Nine new sliders: guardian size, feet row, sideways shift, descent distance and time, cool-down, hold, column size, letterbox." }], who: "hina", boss: "aeg", foes: 3, name: "Aegis Field", icon: "i_aegis", tag: "Spell · every creature in the scene",
  intro: "Hina raises the Shield of Egis and a pillar of light breaks upward. A great sigil of light draws itself across the whole battlefield floor, shafts of light fall and angel feathers flutter down. The screen letterboxes and a colossal shield guardian descends in a column of light behind the battlers; it flares, and a golden ward settles on every creature, friend and foe. Then it rises away into light.",
  rules: "All creatures in the scene are warded until the end of the round. The game applies the ward at the ◆ beat (the first bubble).",
  tune: [
    T("gather", "Wind-up (ms)", 900, 400, 1600, 20), T("circle", "Magic circle size (%)", 120, 50, 250, 5), T("pillar", "Light pillar size (%)", 260, 100, 500, 10),
    T("draw", "Sigil draw-in (ms)", 1500, 600, 2600, 20), T("size", "Sigil size (% of the field)", 100, 50, 150, 5), T("sy", "Sigil floor squash (%)", 36, 20, 60, 1),
    T("sigx", "Sigil sideways shift (px)", 0, -300, 300, 10), T("sigy", "Sigil height on the field (px)", 400, 250, 560, 5), T("spin", "Sigil turn (deg over the move)", 40, 0, 180, 5), T("bright", "Sigil brightness (%)", 55, 15, 100, 5),
    T("rays", "Light shafts (%)", 70, 0, 100, 5), T("feathers", "Feathers size (%)", 100, 50, 200, 5), T("fdens", "Feather layers", 2, 1, 3, 1),
    T("gap", "Time between wards (ms)", 110, 0, 300, 10), T("ward", "Ward bubble size (%)", 120, 60, 220, 5), T("hold", "Ward bubble hold (ms)", 1100, 400, 2000, 50),
    T("gsize", "Guardian height (px)", 520, 300, 900, 10), T("gfeet", "Guardian feet row (px)", 600, 300, 760, 5), T("gx", "Guardian sideways shift (px)", 0, -400, 400, 10), T("gdrop", "Guardian descent (px)", 220, 0, 500, 10),
    T("gdesc", "Guardian descent (ms)", 1100, 400, 2200, 20), T("gcool", "Light cools into the guardian (ms)", 650, 200, 1500, 10), T("gpose", "Guardian hold before the ward (ms)", 350, 0, 1200, 10), T("gcol", "Guardian light column (% of its height)", 110, 50, 200, 5), T("bars", "Letterbox bars (% of the screen)", 9, 0, 15, 1),
    T("tail", "Fade-out (ms)", 1700, 600, 3000, 50), T("dim", "Scene dim (%)", 55, 0, 85, 5), T("shk", "Pillar shake (px)", 6, 0, 20, 1), TP()],
  beats: [
    { name: "Raise the Aegis", note: "the scene dims to deep blue, motes of light gather, a circle draws itself under Hina", run: async (C) => { const a = WA(), ms = tv(C, "gather");
      C.L = aegAll(); C.sig = Object.assign(AEG_REC({}), { a: 0, sweep: 0, rot: 0, pulse: 0, on: true });
      fdim(tv(C, "dim") / 100, 500, "#050a1e").catch(() => {}); sfx("magic1", .35); sfx("up2", .3);
      lean(a, -7 * a.baseFlip, 380).catch(() => {}); liftTo(a, 6 * a.s, 500).catch(() => {}); flashActor(a, "#ffe9a8", ms).catch(() => {});
      C.circle = bbFx("aeg_circle", feet(a), a, tv(C, "circle") / 100 * 1.1);
      const h = hand(a);
      for (let i = 0; i < nP(C, 34); i++) { const an = rnd(0, Math.PI * 2), d = rnd(120, 260) * a.s, x0 = h.x + Math.cos(an) * d, y0 = h.y + Math.sin(an) * d * .7, life = rnd(ms * .6, ms * .95);
        addP("hit", { x: x0, y: y0, life, draw: (c, p, u) => { const e = EASE.inCubic ? EASE.inCubic(u) : u * u * u, x = lerp(x0, h.x, e), y = lerp(y0, h.y, e); glow(c, x, y, 7, AEG_GOLD, .9 * Math.min(1, u * 4)); glow(c, x, y, 2.5, "255,255,255", 1); } }); }
      await wait(ms); } },
    { name: "Ignite", note: "a pillar of light fires up from Hina, a white flash", run: async (C) => { const a = WA();
      sfx("saint2", .5); sfx("flash2", .35); flash("#fff6dc", .55, 40, 380).catch(() => {}); shake(tv(C, "shk"), 420).catch(() => {});
      C.pillar = bbFx("aeg_pillar", feet(a), a, tv(C, "pillar") / 100);
      ring(feet(a), { rgb: AEG_GOLD, r0: 20, r1: 260, ms: 700, w: 5, s: a.s }); ring(feet(a), { rgb: AEG_WHITE, r0: 10, r1: 160, ms: 520, w: 3, s: a.s });
      await wait(650); } },
    { name: "The sigil", note: "a sigil of light draws itself over the whole field; shafts of light fall", run: async (C) => { const ms = tv(C, "draw");
      // the sigil lives from here to the end of the move: one ground particle drives it from C.sig
      const R = W * .5 * tv(C, "size") / 100, cx = W / 2 + tv(C, "sigx"), cy = tv(C, "sigy"), sy = tv(C, "sy") / 100, spin = tv(C, "spin") * Math.PI / 180;
      const cv = document.createElement("canvas"); cv.width = cv.height = 768; C.sig.a = 1; const el0 = (tv(C, "gather") + 650) / 1000;
      if (AEG_GAME && PHASE === "dry") ME_PROP_SRC.add(M.sprites.aeg_sigil);
      addP(AEG_FLOOR, { x: cx, y: cy, life: 1e9, update: (p) => { if (!C.sig.on) p.dead = true; }, draw: (c, p) => { const g = C.sig; if (!g.on) { p.t = p.life; return; } const el = el0 + p.t / 1000;
        aegSigilFrame(cv, aegImg(), { sweep: g.sweep, rot: el * spin / 6, a: g.a * tv(C, "bright") / 100, pulse: g.pulse + .12 * Math.sin(el * 3.2) * (g.sweep >= 1 ? 1 : 0) });
        glow(c, p.x, p.y, R * .55, AEG_GOLD, .16 * g.a); aegFloor(c, cv, p.x, p.y, R, sy); } });
      sfx("magic4", .4); sfx("bell1", .3); sfx("starlight", .35); rumble(true, 1.5);
      // the light shafts (front + light layers only: the back layer of weather/god-rays paints a sky)
      const rk = tv(C, "rays") / 100; if (rk > 0) { const pt = { x: W / 2, y: H * .97 }, sc = (W * 1.05) / (640 * .55);
        C.rays = [clip("px_aeg_godrays_front", pt, { scale: sc, z: 3980, opacity: rk, loop: true, fadeIn: 600 }), clip("px_aeg_godrays_light", pt, { scale: sc, z: 3981, opacity: rk, loop: true, fadeIn: 600, blend: "plus-lighter" })]; }
      await tween(ms, EASE.inOut || EASE.sine, (t) => { C.sig.sweep = t; });
      // complete: the sigil flares once
      rumble(false); sfx("saint1", .45); flash("#fff3cf", .3, 40, 320).catch(() => {});
      tween(500, EASE.out, (t) => { C.sig.pulse = .8 * (1 - t); }).catch(() => {});
      ring({ x: cx, y: cy }, { rgb: AEG_WHITE, r0: R * .2, r1: R * 1.05, ms: 800, w: 6, sy, s: 1 });
      // the feathers start to fall (back layer under the battlers, front over, light added)
      // two 840 px tiles of fu/aegis-feathers side by side at 1:1 (the library caps one effect at 480 art px); layer 2 = the pair swapped, shifted half a tile
      const fk = tv(C, "feathers") / 100, fsc = fk / .55, n = tv(C, "fdens"); C.feathers = [];
      for (let i = 0; i < n; i++) for (const [j, key] of [[-1, i ? "aeg_feathers_b" : "aeg_feathers_a"], [1, i ? "aeg_feathers_a" : "aeg_feathers_b"]]) {
        const pt = { x: W / 2 + j * 420 * fk + (i % 2) * 210 * fk - (i === 2 ? 420 * fk : 0), y: H * .99 - i * 24 }, rate = 1 - i * .12;
        C.feathers.push(clip("px_" + key + "_back", pt, { scale: fsc, loop: true, parent: $("fground"), fadeIn: 500, rate }), clip("px_" + key + "_front", pt, { scale: fsc, z: 3992, loop: true, fadeIn: 500, rate }), clip("px_" + key + "_light", pt, { scale: fsc, z: 3993, loop: true, fadeIn: 500, rate, blend: "plus-lighter" })); }
      const a = WA(); aegStopAfter(bbFx("aeg_featherburst", hand(a), a, 1.4), 2200, 400);
      await wait(350); } },
    { name: "The guardian descends", note: "letterbox bars, the field darkens, a colossal shield guardian comes down in a column of light behind the battlers", run: async (C) => { const ms = tv(C, "gdesc");
      const cx = W / 2 + tv(C, "sigx") + tv(C, "gx"), fy = tv(C, "gfeet"), gh = tv(C, "gsize");
      aegBars(C, true); fdim(Math.min(.9, tv(C, "dim") / 100 + .2), 500, "#03061a").catch(() => {}); sfx("saint3", .5); sfx("up4", .35); sfx("magic3", .3);
      tween(500, EASE.out, (t) => { C.sig.pulse = .6 * t; }).catch(() => {});
      // the column it comes down in
      C.gcol = aegFx("aeg_pillar", { x: cx, y: fy }, gh * tv(C, "gcol") / 100);
      addP(AEG_FLOOR, { x: cx, y: fy - gh * .45, life: 1e9, update: (p) => { if (!C.guard || !C.guard.on) p.dead = true; }, draw: (c, p) => { if (!C.guard || !C.guard.on) { p.t = p.life; return; } glow(c, p.x, p.y, gh * .55, AEG_GOLD, .22 * C.guard.glow); glow(c, p.x, p.y, gh * .25, AEG_WHITE, .25 * C.guard.glow); } });
      // the guardian: behind every battler (z 1), starts as a white silhouette above, comes down, cools into its colours
      // three copies, each with a constant filter (the game bakes a filter once): o = its colours, ow = a white silhouette over it
      // (cross-faded for the white-hot → colours cool), og = the silhouette added as light (the flare)
      const o = sprite(M.sprites.aeg_guardian, $("factors"), { x: cx, y: fy, h: gh, z: 1, opacity: 0 });
      const ow = sprite(M.sprites.aeg_guardian, $("factors"), { x: cx, y: fy, h: gh, z: 2, opacity: 0, filter: "brightness(6) saturate(0)" });
      const og = sprite(M.sprites.aeg_guardian, $("factors"), { x: cx, y: fy, h: gh, z: 3, opacity: 0, filter: "brightness(6) saturate(0)", blend: "plus-lighter" });
      C.guard = AEG_REC({}); Object.assign(C.guard, { o, ow, og, on: true, glow: 0, drop: -tv(C, "gdrop") });
      addP("hit", { x: 0, y: 0, life: 1e9, update: (p) => { if (!C.guard.on) p.dead = true; }, draw: (c, p) => { const g = C.guard; if (!g.on) { p.t = p.life; return; } const oy = g.drop + Math.sin(p.t / 520) * 6; for (const s of [o, ow, og]) s.set({ oy }); } });
      await tween(ms, EASE.outCubic, (t) => { C.guard.drop = -tv(C, "gdrop") * (1 - t); ow.set({ opacity: Math.min(1, t * 2.2) }); C.guard.glow = t; });
      sfx("bell2", .4); shake(tv(C, "shk") + 4, 600).catch(() => {}); flash("#ffffff", .35, 40, 420).catch(() => {});
      ring({ x: cx, y: fy }, { rgb: AEG_WHITE, r0: 40, r1: W * .45, ms: 900, w: 7, sy: tv(C, "sy") / 100, s: 1 });
      aegStopAfter(aegFx("aeg_featherburst", { x: cx, y: fy - gh * .55 }, gh * .9), 2400, 500);
      o.set({ opacity: 1 });
      await tween(tv(C, "gcool"), EASE.sine, (t) => { ow.set({ opacity: 1 - t }); og.set({ opacity: .35 * (1 - t) }); });
      if (C.gcol) C.gcol.stop(500);
      await wait(tv(C, "gpose")); } },
    { name: "The ward", gate: true, note: "a golden bubble settles on every creature, friend and foe", run: async (C) => { const L = C.L, gap = tv(C, "gap"), k = tv(C, "ward") / 100, hold = tv(C, "hold");
      if (C.guard) { const o = C.guard.o, og = C.guard.og, cx = o.x, cy = o.y - o.h * .55; sfx("saint5", .5); sfx("flash2", .4);
        tween(380, EASE.out, (t) => { og.set({ opacity: .7 * Math.sin(t * Math.PI) }); C.guard.glow = 1 + 1.5 * Math.sin(t * Math.PI); }).catch(() => {});
        flash("#fff8e0", .55, 40, 360).catch(() => {}); shake(tv(C, "shk") + 6, 520).catch(() => {});
        ring({ x: cx, y: o.y }, { rgb: AEG_GOLD, r0: 60, r1: W * .62, ms: 700, w: 9, sy: tv(C, "sy") / 100, s: 1 }); C.sig.pulse = .9; tween(600, EASE.out, (t) => { C.sig.pulse = .9 * (1 - t); }).catch(() => {});
        for (let i = 0; i < nP(C, 26); i++) { const an = rnd(0, Math.PI * 2), v = rnd(.4, 1.1); addP("hit", { x: cx, y: cy, vx: Math.cos(an) * v, vy: Math.sin(an) * v * .7, drag: .985, life: rnd(500, 900), draw: (c, p, u) => glow(c, p.x, p.y, 6, AEG_GOLD, 1 - u) }); }
        await wait(160); }
      sfx("powerup", .45); sfx("reflection", .35);
      for (let i = 0; i < L.length; i++) { const t = L[i]; if (i === 0) markGate();
        aegStopAfter(bbFx("aeg_shield", feet(t), t, k), hold, 450);
        clip("051_powerup_1", feet(t), { scale: tokenScaleAt(OY(t)) * .8, opacity: .7 });
        flashActor(t, "#ffe8a0", 420).catch(() => {}); twinkles(center(t), { n: nP(C, 6), r: wid(t) * .7, rgb: AEG_GOLD });
        if (i % 2 === 0) sfx(i % 4 ? "heal2" : "item3", .22);
        await wait(gap); }
      await wait(Math.max(0, hold - gap * L.length * .5)); } },
    { name: "Afterglow", note: "the sigil fades to a faint ring and out, the last feathers settle, the dim lifts", run: async (C) => { const ms = tv(C, "tail"), a = WA();
      liftTo(a, 0, 400).catch(() => {}); lean(a, 0, 320).catch(() => {}); sfx("wind4", .2);
      if (C.guard) { const g = C.guard, o = g.o, ow = g.ow, og = g.og; sfx("up3", .3); aegStopAfter(aegFx("aeg_featherburst", { x: o.x, y: o.y - o.h * .5 }, o.h), 2000, 500);
        tween(ms * .75, EASE.inCubic, (t) => { g.drop = -tv(C, "gdrop") * 1.2 * t; o.set({ opacity: 1 - t }); ow.set({ opacity: Math.min(1, t * 1.6) * (1 - t) }); og.set({ opacity: .4 * t * (1 - t) }); g.glow = 1 - t; })
          .then(() => { g.on = false; for (const s of [o, ow, og]) s.remove(); }).catch(() => {}); }
      aegBars(C, false, ms * .6).catch(() => {});
      for (const v of C.feathers || []) v.stop(ms * .9);
      for (const v of C.rays || []) v.stop(ms * .7);
      if (C.circle) C.circle.stop(500); if (C.pillar) C.pillar.stop(400);
      fdim(0, ms * .8).catch(() => {});
      await tween(ms, EASE.sine, (t) => { C.sig.a = 1 - t; });
      C.sig.on = false; } },
  ] });
