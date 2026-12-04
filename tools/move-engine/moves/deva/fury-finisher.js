// ───────── Fists of Fury · Overdrive finisher (round 1, 2026-12-04) + the recovered v1 rush (mockup v3, 2026-11-08)
// Loaded after deva.js on the separate finisher page (fury-page.js); uses Deva's helpers (energyFist, barrageFist, ggImpact,
// barrageGhost, devaBlink, holdHurt, handPt, inForm) and the engine's. Not wired into the game yet.
GROUPS.od = "Overdrive finisher · round 1";
GROUPS.v1 = "Recovered: the first version (11-08)";
const FF_PARTY = () => (typeof PARTY !== "undefined" && PARTY.length ? PARTY : DEVA_TARGETS());
const FF_NAMES = FF_PARTY().map((a) => a.id[0].toUpperCase() + a.id.slice(1));   // the stage order
const ffTarget = (C) => FF_PARTY()[tv(C, "tgt")] || FF_PARTY()[0];
// ── the game port (r7 approved 2026-12-04 → tools/move-engine/build/deva-anims.js FURY). The page draws on its own DOM layers;
// the game plays the same beats through game/cinema.js (bystander fade, field blur, parallax strip, the KO-fall pose, the
// target's Crisis) and odLaunchG / odReturnG below. Numbers: the game's Chain 12 is cued with gameNum, n - 1 strikes during
// the barrage and the last on the giant fist (the page's "the rest"); Execute's blow is drawn only (its x2 is in the
// game's own numbers). The page's stand-in bar beat is skipped: the game's own Overdrive bar fires before the action.
const ffBlur = (px, ms) => (IN_GAME ? meFieldBlur(px, ms) : odBlur(px, ms));
const ffCrisis = (C, t) => (IN_GAME ? meInCrisis(t) : !!tv(C, "crisis"));
const ffStrikes = (t) => (IN_GAME ? (moveStrikes(t).length || 12) : 12);

// v1's fist: one energy fist from her front to a point on the target, a short afterimage streak, a pop on contact
function rushFist(color, from, to, C, { big = false, whiff = false, size = null, flight = null } = {}) {
  const sc = big ? 2.1 : rnd(.55, 1.05), h = (size ?? tv(C, "size")) * sc;
  const f = energyFist(color, from.x, from.y + h * .5, h, 0); f.opacity = big ? 1 : rnd(.8, 1);
  f.m.style.filter += " brightness(1.25) drop-shadow(0 0 3px #fff)"; f.apply();
  const p0 = { x: from.x, y: from.y }, dir = Math.atan2(to.y - p0.y, to.x - p0.x);
  const end = whiff ? { x: to.x + Math.cos(dir) * 120, y: to.y + Math.sin(dir) * 60 } : to;
  f.rot = dir * 180 / Math.PI - 90 + rnd(-8, 8); f.apply();
  const ms = (flight ?? tv(C, "flight")) * (big ? 1.8 : rnd(.8, 1.2)); let lastG = 0;
  return tween(ms, EASE.inCubic, (u) => {
    f.x = lerp(p0.x, end.x, u); f.y = lerp(p0.y, end.y, u) + h * .5; f.z = Math.round(f.y) + 3; f.apply();
    if (u - lastG > .34 && !FAST) { lastG = u; const g = sprite(f.m.getAttribute("src"), $("factors"), { x: f.x, y: f.y, h, z: f.z - 1, opacity: .35, filter: f.m.style.filter });
      g.rot = f.rot; g.apply(); g.fade(0, 160).then(() => g.remove()).catch(() => g.remove()); }
  }).then(() => (whiff ? f.fade(0, 120) : tween(70, EASE.out, (u) => { f.sx = f.sy = 1 + u * .25; f.opacity = 1 - u; f.apply(); }))
    .then(() => f.remove()).catch(() => f.remove()));
}

// ═════════ v1 (mockup v3, 11-08 22:39): the JoJo rush-down, as it was (random enemies, a dash beside each, giant last fist)
async function v1Blow(t, C, color, hit) {
  const D = DV(), n = tv(C, "perBlow"), ticks = hit ? splitTicks(C.dmgPer, n) : null, ctr = center(t), front = { x: OX(D) + wid(D) * 1.0, y: OY(D) - hgt(D) * .55 };
  const done = [];
  for (let k = 0; k < n; k++) {
    const from = { x: front.x + rnd(-24, 18), y: front.y + rnd(-70, 55) }, to = { x: ctr.x + rnd(-hgt(t) * .18, hgt(t) * .14), y: ctr.y + rnd(-hgt(t) * .3, hgt(t) * .3) };
    sfx(k % 2 ? "blowA" : "blowB", .45, rnd(1.05, 1.3));
    done.push(rushFist(color, from, to, C, { whiff: !hit }).then(() => {
      if (!hit || FAST) return;
      clip(k % 3 ? "002_hit_effect" : "001_hit_physical", to, { scale: t.s * rnd(.35, .55) });
      dmgNum(t.id, numAt(t), ticks[k], { element: "physical", cascade: (k % 4) + 1 }); if (k % 2 === 0) hitReact(t, "normal");
    }));
    await wait(tv(C, "rate"));
  }
  if (!hit) missFx(t);
  return Promise.all(done);
}
def("fury_v1", { boss: "v1", status: "recovered · reference", icon: "deva_fury", name: "Fists of Fury · v1 rush", tag: "Mockup v3 · 2026-11-08 · random enemies",
  intro: "Recovered from the 11-08 session (mockup v3, the version you later called \"the first version\"). A JoJo-style rush-down: she dashes up beside each target in turn and unloads a burst of about ten fists at point-blank range. Each rolled blow is one damage value split into ticks, a miss whiffs past, speed lines and a rumble run underneath, and a giant last fist knocks the final target back. It is played here as it was, on today's stage.",
  rules: "Reference only: the code was rebuilt from the 11-08 session's own edits (part-deva3.js plus its point-blank, spacing and brightness fixes). It targets random enemies, as it did then.",
  tune: [T("blows", "Rolled blows", 5, 1, 8, 1), T("perBlow", "Fists per blow (ticks)", 10, 3, 16, 1), T("rate", "Fist interval (ms)", 32, 15, 120, 3),
    T("flight", "Fist flight (ms)", 90, 50, 300, 5), T("size", "Fist size (px)", 104, 40, 160, 2), T("pause", "Pause between blows (ms)", 60, 0, 500, 10),
    T("dash", "Dash between targets (ms)", 150, 60, 500, 10)],
  beats: [
    inForm("fury"),
    { name: "Close in", note: "a dash at the party, afterimages", run: async () => { const D = DV(); sfx("evasion", .5); await moveActor(D, 1060, 400, 480, EASE.outCubic, { hop: 6, trail: .12 }); } },
    { name: "Wind-up", note: "aura flares, the arms draw back", run: async () => { const D = DV(); sfx("powerup", .45);
      clip("051_powerup_1", feet(D), { scale: D.s, filter: tint(5, 6, 1.1) }); await lean(D, -9, 420, EASE.out); } },
    { name: "The rush", note: "bursts of fists, one roll per blow", gate: true, run: async (C) => {
      const D = DV(); C.dmgPer = 28; lean(D, 7, 160).catch(() => {}); rumble(true, 2);
      speedLines(true, { vp: FCAM.screen(center(D)), color: "255,200,170", alpha: .35, n: 30 });
      const all = [];
      for (let b = 0; b < tv(C, "blows"); b++) {
        const t = pick(FF_PARTY()), hit = rollHit(.65);
        sfx("evasion", .3, 1.3); await moveActor(D, t.x - (wid(t) * .5 + wid(D) * 1.05 + 30), t.y + 6, tv(C, "dash"), EASE.outCubic, { trail: .3 });
        all.push(v1Blow(t, C, "red", hit));
        if (b === 0) markGate();
        await wait(tv(C, "rate") * tv(C, "perBlow"));
        await wait(tv(C, "pause"));
      }
      await Promise.all(all); rumble(false); speedLines(false); } },
    { name: "Last fist", note: "a giant blow on the last target", run: async (C) => {
      const D = DV(), t = pick(FF_PARTY()); sfx("swing", .6); await lean(D, -6, 140, EASE.out); lean(D, 10, 90).catch(() => {});
      await rushFist("red", { x: OX(D) + wid(D) * .4, y: OY(D) - hgt(D) * .55 }, center(t), C, { big: true });
      sfx("blowL", 1); flash("#fff", .3, 30, 200).catch(() => {}); shake(12, 360).catch(() => {});
      clip("021_hit_special_1", center(t), { scale: t.s * .5 });
      dmgNum(t.id, numAt(t), 14, { element: "physical" }); hitReact(t, "strong");
      slide(t, -face(t) * 40, 180).then(() => slide(t, 0, 420, 0)).catch(() => {}); } },
    { name: "Return", note: "", run: async () => { const D = DV(); await lean(D, 0, 300, EASE.sine); await moveActor(D, D.x, D.y, 650, EASE.sine, { hop: 8, trail: .2 }); await wait(500); } },
  ] });

// ═════════ The Overdrive finisher. One target (lowest HP %).
// r2 = the r1 note (db reviews/rmx8rt3br): black dim, the others fade out, a Fists of Focus teleport, a narrow cone, a
// longer barrage, horizontal speed lines + blurred field while the target is pushed back. The r9 bar fires first.
// r3 = the r2 note (db reviews/rmx8ta6cb): a fake parallax background (a seamless strip, three layers at different
// speeds) streams past behind the pair during the barrage, Guilty Gear dust clouds at the target's feet and behind her,
// and the final punch launches the target off the screen Smash-KO style: King Gorger's defeat style "launched"
// (battle-director/defeat-styles.js + defeat-fx.js runLaunched), its config and canvas drawing read from the repo
// (fury-page.js injects window.ODL). "The target" picks KO'd (the beam) or survives (launched, then lands back).

// the r9 bar, built from the game's own cast-bar.js CSS + padlock (fury-page.js injects window.OD_BAR_CSS / OD_LOCK_SVG)
function odBar(D, C) {
  let root = document.getElementById("fu-cast-root");
  if (!root) { root = document.createElement("div"); root.id = "fu-cast-root"; $("screen").appendChild(root); }
  const el = document.createElement("div");
  el.className = "fu-cb foe gauge near in";
  el.innerHTML = '<div class="ic"><img alt=""></div><div class="bd"><div class="nt"></div><div class="tr"><div class="fl"><div class="hz"></div></div></div></div>';
  el.querySelector("img").src = M.sprites.icon_fury;
  const nt = el.querySelector(".nt"); nt.textContent = "Overdrive";
  const lk = document.createElement("span"); lk.className = "lk"; lk.innerHTML = window.OD_LOCK_SVG || ""; nt.appendChild(lk);
  el.querySelector(".fl").style.width = "100%";
  const p = FCAM.screen({ x: OX(D), y: OY(D) - (D.lift || 0) - hgt(D) - 6 });
  el.style.left = p.x + "px"; el.style.top = p.y + "px"; el.style.setProperty("--s", tv(C, "barSc"));
  root.appendChild(el);
  return el;
}
function odBarFinish(el) {   // cast-bar.js finish(): flare layers, sparks, then .fin (the padlock's shackle springs open)
  const ic = el.querySelector(".ic"), add = (cls, to, first) => { const e = document.createElement("div"); e.className = cls; first ? to.prepend(e) : to.append(e); return e; };
  el.classList.remove("in", "near");
  for (const k of ["hl", "ry", "wv"]) add(k, ic, true);
  add("fs", ic);
  for (let i = 0; i < 8; i++) { const e = add("sk", el), a = rnd(0, 6.28), d = 30 + rnd(0, 50); e.style.setProperty("--dx", `${Math.cos(a) * d}px`); e.style.setProperty("--dy", `${Math.sin(a) * d - 20}px`); }
  el.classList.add("fin");
}
// the field's blur (the mockup's 3D field canvas)
const odBlur = (px, ms) => { const f = $("fieldgl"); if (!f) return Promise.resolve(); const m = /blur\(([\d.]+)px\)/.exec(f.style.filter || ""), b0 = m ? +m[1] : 0;
  return tween(ms, EASE.sine, (u) => { const b = lerp(b0, px, u); f.style.filter = b > .05 ? `blur(${b.toFixed(2)}px)` : ""; }); };

// ───────── the fake parallax background: three seamless strips (far: the arena floor itself, blurred and mirrored so
// it tiles; mid: dust smears; near: bright streaks) in a box that rides with the camera, scrolling against the push
let OD_TEX = null;
async function odTextures() {
  if (OD_TEX) return OD_TEX;
  const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = M.sprites.tg_bg; });
  const TW = 1024, TH = 512, mk = () => { const c = document.createElement("canvas"); c.width = TW * 2; c.height = TH; return c; };
  // far: a band of the floor at the fight's height, blurred, mirrored into a seamless 2x tile, darkened
  const far = mk(), fx = far.getContext("2d");
  if (img) { const sy = img.height * .42, sh = img.height * .38; fx.filter = "blur(5px) brightness(.62) saturate(.9)";
    fx.drawImage(img, 0, sy, img.width, sh, 0, 0, TW, TH); fx.save(); fx.translate(TW * 2, 0); fx.scale(-1, 1); fx.drawImage(img, 0, sy, img.width, sh, 0, 0, TW, TH); fx.restore(); fx.filter = "none"; }
  else { fx.fillStyle = "#2a2238"; fx.fillRect(0, 0, TW * 2, TH); }
  const streaks = (c, n, rgb, a0, a1, w0, w1, l0, l1) => { const x = c.getContext("2d"), R = MOVE_RNG;
    for (let i = 0; i < n; i++) { const y = R() * TH, len = l0 + R() * (l1 - l0), w = w0 + R() * (w1 - w0), x0 = R() * TW * 2, a = a0 + R() * (a1 - a0);
      for (const ox of [0, -TW * 2, TW * 2]) {   // wrap so the tile stays seamless
        const g = x.createLinearGradient(x0 + ox, 0, x0 + ox + len, 0); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(.5, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = g; x.fillRect(x0 + ox, y - w / 2, len, w); } } return c; };
  const mid = streaks(mk(), 70, "205,180,165", .12, .32, 6, 26, 220, 700);   // dust smears
  const near = streaks(mk(), 46, "255,235,220", .25, .6, 1.5, 4, 260, 900);   // bright streaks
  OD_TEX = { far: far.toDataURL("image/jpeg", .85), mid: mid.toDataURL(), near: near.toDataURL(), w: TW * 2, h: TH };
  return OD_TEX;
}
function odParallaxOn(C) {
  const box = document.createElement("div"); box.id = "odpar";
  Object.assign(box.style, { position: "absolute", overflow: "hidden", pointerEvents: "none", opacity: 0 });
  $("field").insertBefore(box, $("fground"));
  const L = [["far", .55, 1], ["mid", 1.25, .9], ["near", 2.6, .8]].map(([k, sp, op]) => { const d = document.createElement("div");
    Object.assign(d.style, { position: "absolute", inset: 0, backgroundRepeat: "repeat-x", opacity: op, mixBlendMode: k === "far" ? "normal" : "screen" }); box.appendChild(d); return { k, sp, d }; });
  odTextures().then((T) => L.forEach((l) => { l.d.style.backgroundImage = `url(${T[l.k]})`; }));
  const P = { box, L, off: 0, op: 0 };
  P.place = () => { const w = W * 1.6 / FCAM.z, h = H * 1.6 / FCAM.z; Object.assign(box.style, { left: (FCAM.x - w / 2) + "px", top: (FCAM.y - h / 2) + "px", width: w + "px", height: h + "px" });
    for (const l of L) { l.d.style.backgroundSize = `auto ${h}px`; l.d.style.backgroundPosition = `${(P.off * l.sp).toFixed(1)}px 0`; } box.style.opacity = P.op; };
  return P;
}

// ───────── King Gorger's Smash KO, ported from defeat-fx.js runLaunched onto the page's camera (world space, projected
// every frame through FCAM, like the game projects through canvas.stage). KO = the beam at the exit; survive = no beam,
// the sprite flies on off the far edge, and odReturn brings it back in from the opposite edge once the camera is home.
function odCanvas(z) { const c = document.createElement("canvas"); c.width = W; c.height = H; Object.assign(c.style, { position: "absolute", left: 0, top: 0, width: W + "px", height: H + "px", zIndex: z, pointerEvents: "none" }); $("screen").appendChild(c); return { c, ctx: c.getContext("2d") }; }
function odRayExit(p, d, v) { let t = Infinity;
  if (d.x > 0) t = Math.min(t, (v.x1 - p.x) / d.x); else if (d.x < 0) t = Math.min(t, (v.x0 - p.x) / d.x);
  if (d.y > 0) t = Math.min(t, (v.y1 - p.y) / d.y); else if (d.y < 0) t = Math.min(t, (v.y0 - p.y) / d.y);
  return Number.isFinite(t) ? Math.max(0, t) : 0; }
async function odLaunch(C, t, D, { ko, onFreeze }) {
  const G = window.ODL, cfg = G.cfg, Hs = cfg.hitstop, L = cfg.launch, B = cfg.blast;
  const body = { x: OX(t), y: OY(t) - hgt(t) / 2, w: wid(t), h: hgt(t) };
  const side = Math.sign(OX(t) - OX(D)) || 1, ang = L.angleDeg * Math.PI / 180, dir = { x: side * Math.cos(ang), y: -Math.sin(ang) };
  const hit = { x: body.x - side * body.w * .3, y: body.y - body.h * .05 };
  const saved = { x: FCAM.x, y: FCAM.y, z: FCAM.z, r: 0 };   // the view the camera comes back to: the one before the punch-in, as in the game
  const exitDist = odRayExit(body, dir, { x0: saved.x - W / 2 / saved.z, x1: saved.x + W / 2 / saved.z, y0: saved.y - H / 2 / saved.z, y1: saved.y + H / 2 / saved.z });
  const exit = { x: body.x + dir.x * exitDist, y: body.y + dir.y * exitDist };
  const speed = exitDist / Math.max(1, L.edgeMs), flyEnd = ko ? Math.min(L.edgeMs * 1.6, (exitDist + L.overshoot * body.h) / Math.max(1e-6, speed))
    : (exitDist + Math.hypot(body.w, body.h)) / Math.max(1e-6, speed);   // survives: fly on until the whole sprite has left the frame
  const flightAt = (u) => ({ x: body.x + dir.x * speed * u, y: body.y + dir.y * speed * u }), tBlast = Hs.ms + L.edgeMs;
    FCAM.to({ x: (body.x + hit.x) / 2, y: body.y, z: saved.z * Hs.zoom, r: 0 }, Hs.zoomInMs, EASE.outCubic).catch(() => {});
  const under = odCanvas(30), copy = sprite(t.media.getAttribute("src"), $("screen"), { h: body.h, z: 31 }), fx = odCanvas(32);
  copy.flip = t.flip; t.el.style.opacity = 0;
  const lines = Array.from({ length: Hs.lines }, () => ({})), beamParts = G.makeBeam(B), diag = Math.hypot(W, H);
  let released = false, blasted = false, lineRoll = -Infinity, froze = false;
  const place = (wp, rot, filter) => { const s = FCAM.screen(wp), hS = body.h * FCAM.z; copy.set({ x: s.x, y: s.y + hS / 2, h: hS, rot: rot * -copy.flip, opacity: 1 }); copy.m.style.filter = filter; };
  const total = ko ? cfg.totalMs : Hs.ms + flyEnd + 40;

  wait(Hs.ms).then(() => sfx("koswing", .5)); if (ko) wait(tBlast).then(() => sfx("koboom", .55));
  await tween(total, EASE.lin, (k) => {
    const tm = k * total, hS = body.h * FCAM.z; under.ctx.clearRect(0, 0, W, H); fx.ctx.clearRect(0, 0, W, H);
    if (tm < Hs.ms) {   // ── the freeze ──
      if (!froze) { froze = true; onFreeze && onFreeze(); }
      const kk = tm / Hs.ms, amp = body.h * (Hs.shake[0] + (Hs.shake[1] - Hs.shake[0]) * kk);
      const p = { x: body.x + Math.sin(tm * Hs.shakeHz) * amp, y: body.y + Math.cos(tm * Hs.shakeHz * 1.7) * amp * .35 };
      const strobe = tm < Hs.strobeUntilMs && Math.floor(tm / Hs.strobeMs) % 2 === 0;
      place(p, 0, strobe ? "brightness(2.6) saturate(0.2)" : "");
      const env = Math.min(1, tm / 90) * (1 - G.clamp01((tm - (Hs.ms - 160)) / 160)), c = FCAM.screen(body);
      G.drawHitDim(under.ctx, under.c, c, hS, Hs.dim * env);
      if (tm - lineRoll > 60) { lineRoll = tm; G.rollSpeedLines(lines); }
      G.drawSpeedLines(under.ctx, under.c, c, hS, lines, (Hs.lineAlpha ?? .4) * env);
      G.drawImpact(fx.ctx, FCAM.screen(hit), hS, cfg.impact, tm);
      return;
    }
    // ── the launch ──
    if (!released) { released = true; FCAM.to(saved, L.zoomOutMs, EASE.outCubic).catch(() => {}); if (L.kick) shake(L.kick.px, L.kick.ms).catch(() => {}); }
    const u = tm - Hs.ms, dimOut = 1 - G.clamp01(u / 120);
    if (dimOut > 0) { under.ctx.globalCompositeOperation = "source-over"; under.ctx.fillStyle = `rgba(14,8,26,${Hs.dim * .75 * dimOut})`; under.ctx.fillRect(0, 0, W, H); }
    G.drawImpact(fx.ctx, FCAM.screen(hit), hS, cfg.impact, tm);
    const tailU = Math.max(0, u - L.trailMs), headU = Math.min(u, flyEnd);
    if (headU > tailU) { const pts = []; for (let i = 0; i <= 12; i++) pts.push(FCAM.screen(flightAt(tailU + (headU - tailU) * (i / 12)))); G.drawJetTrail(under.ctx, pts, hS, L.trailAlpha); }
    for (const at of L.rings) { const u0 = at * L.edgeMs; G.drawAirRing(under.ctx, FCAM.screen(flightAt(u0)), dir, hS, (u - u0) / L.ringMs); }
    if (u <= flyEnd) place(flightAt(u), L.spinDeg * (u / L.edgeMs), ""); else copy.el.style.display = "none";
    if (!ko) return;
    const kd = (tm - (tBlast - (B.dimLeadMs ?? 0))) / (B.ms + (B.dimLeadMs ?? 0));
    if (B.dim && kd >= 0 && kd < 1) { under.ctx.globalCompositeOperation = "source-over"; under.ctx.fillStyle = `rgba(14,8,26,${B.dim * Math.min(1, kd * 6) * (1 - kd * kd)})`; under.ctx.fillRect(0, 0, W, H); }
    if (tm >= tBlast) {
      if (!blasted) { blasted = true; shake(B.shake.px, B.shake.ms).catch(() => {}); }
      const kb = (tm - tBlast) / B.ms, E = FCAM.screen(exit);
      G.drawBeam(fx.ctx, E, Math.atan2(-dir.y, -dir.x), B, beamParts, H, diag, kb, tm - tBlast);
      if (kb < 1) G.drawGlow(fx.ctx, E.x, E.y, H * .16, "255,255,255", .9 * (1 - kb * kb));
      const kf = (tm - tBlast) / (B.flash?.ms ?? 1);
      if (B.flash && kf < 1) { fx.ctx.globalCompositeOperation = "lighter"; fx.ctx.fillStyle = `rgba(255,255,255,${B.flash.alpha * (1 - kf)})`; fx.ctx.fillRect(0, 0, W, H);
        G.drawGlow(fx.ctx, E.x, E.y, H * B.flash.size * (.6 + .4 * kf), "255,255,255", 1 - kf); fx.ctx.globalCompositeOperation = "source-over"; }
    }
  });
  under.c.remove(); fx.c.remove();
  if (ko) { copy.el.remove(); return; }   // gone: the game's defeat flow takes it from here
  // survives: the sprite is gone off the far edge; it comes back from the OTHER edge after the camera is home (odReturn)
  copy.el.style.display = "none"; C.fly = { copy, side, h: body.h };
}

// r4-r6: after the camera is home, the target flies in from the opposite screen edge, as if the punch sent it all the way
// round the world, tumbling: a long arc, a hard bounce off the ground, a short hop, then it skids to its spot with Guilty
// Gear dust kicking up at every contact and along the skid (r6). It lands in its KO sprite when it has one (r6), else the
// hurt squash as before; the KO pose holds until she is home.
const koArt = (id) => (id && window.META && window.META.sprites && window.META.sprites["pose_" + id + "_ko"]) || null;
function odDust(p, side, sc, op = 1) {
  clip("gg_dashsmoke_anim01", { x: p.x, y: p.y }, { scale: sc, flip: side < 0, opacity: op });
}
// end: start on the clip's last frame (already down: it fell during the tumble), held
function odKoPose(t, on, { end = false } = {}) {
  const m = t.media; if (!m || m.tagName !== "VIDEO") return false;
  if (on) { const art = koArt(t.id); if (!art || !t.src) return false; t.koHold = true; m.loop = false; m.src = art;
    if (end) { const last = () => { m.removeEventListener("loadedmetadata", last); try { m.currentTime = Math.max(0, (m.duration || 1) - .04); m.pause(); } catch (e) {} };
      if (m.readyState >= 1) last(); else m.addEventListener("loadedmetadata", last); }
    else m.play().catch(() => {});
    return true; }
  if (t.koHold) { t.koHold = false; m.src = t.src; m.loop = true; m.play().catch(() => {}); }
  return false;
}
async function odReturn(C, t) {
  const F = C.fly; if (!F) return slide(t, 0, 600, 0, EASE.sine);   // (fast replay: no launch was drawn)
  const { copy, side, h } = F;
  await wait(tv(C, "offMs"));
  const from = { x: FCAM.x - side * (W / 2 / FCAM.z + h), y: OY(t) - h * 1.1 }, land = { x: t.x, y: t.y }, ms = tv(C, "backMs"), turns = tv(C, "spins"), arc = tv(C, "arc");
  const dx = land.x - from.x, b1 = { x: from.x + dx * tv(C, "bounceAt"), y: land.y }, b2 = { x: from.x + dx * .9, y: land.y };
  const msA = ms, msB = ms * .32, msC = tv(C, "skidMs"), allMs = msA + msB + msC, dSc = t.s * .5 * tv(C, "dustSc");
  let spent = 0;
  const rotAt = (el) => -side * turns * 360 * (1 - EASE.outCubic(Math.min(1, el / allMs)));
  const put = (x, feetY, rot) => { const s = FCAM.screen({ x, y: feetY - h / 2 }), hS = h * FCAM.z; copy.set({ x: s.x, y: s.y + hS / 2, h: hS, rot, opacity: 1 }); };
  // r7: it tumbles back in its KO sprite too (same rule: when it has one): the fall plays once, then holds down
  const ko = tv(C, "koLand") === 0 && !!koArt(t.id);
  if (ko) { copy.swap(koArt(t.id)); copy.m.loop = false; try { copy.m.currentTime = 0; } catch (e) {} copy.m.play().catch(() => {}); }
  sfx("koswing", .45, 1.15); copy.el.style.display = "";
  // the long arc in from the edge, down onto the ground
  await tween(msA, EASE.in, (k) => { const x = lerp(from.x, b1.x, k), fy = lerp(from.y, b1.y, k) - Math.sin(k * Math.PI) * h * arc; put(x, fy, rotAt(k * msA)); });
  spent = msA;
  // first contact: a hard bounce, dust both ways
  sfx("blowL", .6, .8); sfx("earth2", .45); shake(6, 220).catch(() => {});
  odDust(b1, side, dSc); odDust({ x: b1.x - side * 22, y: b1.y + 3 }, -side, dSc * .75, .8);
  // the hop
  await tween(msB, EASE.lin, (k) => { const x = lerp(b1.x, b2.x, k), fy = land.y - Math.sin(k * Math.PI) * h * arc * .3; put(x, fy, rotAt(spent + k * msB)); });
  spent += msB;
  sfx("earth2", .4, 1.1); odDust(b2, side, dSc * .85);
  // the skid to its spot: dust puffs trail along the ground
  let lastPuff = -1e9;
  await tween(msC, EASE.outCubic, (k) => { const x = lerp(b2.x, land.x, k); put(x, land.y, rotAt(spent + k * msC) * (1 - k));
    const el = k * msC; if (el - lastPuff > tv(C, "puffMs") && k < .92) { lastPuff = el; odDust({ x: x - side * 10, y: land.y + 2 }, side, dSc * lerp(.8, .45, k), lerp(.9, .5, k)); } });
  // settles on its spot: in its KO sprite when it has one, else the squash and hurt as before
  setPos(t, 0, 0); t.el.style.opacity = 1; copy.el.remove(); C.fly = null;
  if (ko && odKoPose(t, true, { end: true })) { sfx("blowL", .55, .7); return; }
  hitReact(t, "strong");
  await tween(360, EASE.outBack, (k) => { t.kx = lerp(1.15, 1, k); t.ky = lerp(.82, 1, k); setPos(t, 0, 0); });
  t.kx = t.ky = 1; holdHurt(t, false);
}

// ───────── the game's launch: the same freeze, flight and painters (defeat-fx.js's own, live), on a battlerCopy of the
// target in world space (the page's copy lives in screen space); no beam. Layers: the dim / speed lines / jet trail /
// air rings at world z 20.8 (over every battler, under the copy at 21), the impact star over it at 22.
const OD_L0 = { hitstop: { ms: 700, zoom: 1.7, zoomInMs: 110, shake: [.075, .02], shakeHz: .62, strobeMs: 55, strobeUntilMs: 330, dim: .4, lines: 36, lineAlpha: .55 },
  launch: { angleDeg: 34, edgeMs: 240, spinDeg: 900, zoomOutMs: 170, kick: { px: 7, ms: 150 }, trailMs: 200, trailAlpha: .75, rings: [0, .45], ringMs: 300 }, impact: null };   // if defeat-fx is not loaded: motion only
async function odLaunchG(C, t, D, { onFreeze }) {
  const G = meDefeatDraw(), cfg = (G && G.style("launched")) || OD_L0, Hs = cfg.hitstop, L = cfg.launch;
  const body = { x: OX(t), y: OY(t) - hgt(t) / 2, w: wid(t), h: hgt(t) };
  const side = Math.sign(OX(t) - OX(D)) || 1, ang = L.angleDeg * Math.PI / 180, dir = { x: side * Math.cos(ang), y: -Math.sin(ang) };
  const hit = { x: body.x - side * body.w * .3, y: body.y - body.h * .05 };
  const saved = { x: FCAM.x, y: FCAM.y, z: FCAM.z, r: 0 };
  const exitDist = odRayExit(body, dir, { x0: saved.x - W / 2 / saved.z, x1: saved.x + W / 2 / saved.z, y0: saved.y - H / 2 / saved.z, y1: saved.y + H / 2 / saved.z });
  const speed = exitDist / Math.max(1, L.edgeMs), flyEnd = (exitDist + Math.hypot(body.w, body.h)) / Math.max(1e-6, speed);   // on until the whole sprite has left the frame
  const flightAt = (u) => ({ x: body.x + dir.x * speed * u, y: body.y + dir.y * speed * u });
  FCAM.to({ x: (body.x + hit.x) / 2, y: body.y, z: saved.z * Hs.zoom, r: 0 }, Hs.zoomInMs, EASE.outCubic).catch(() => {});
  const copy = battlerCopy(t, $("screen"), body.x, body.y + body.h / 2, { h: body.h, z: 4100 }), rs = -meRaw(t).flip;
  copy.flip = TL.TOK[meRaw(t).key].flip; t.el.style.opacity = 0;
  const place = (wp, rot, filter) => copy.set({ x: wp.x, y: wp.y + body.h / 2, h: body.h, rot: rot * rs, opacity: 1, filter });
  const at0 = VT, total = Hs.ms + flyEnd + 40;
  if (G && cfg.impact) {
    const lines = Array.from({ length: Hs.lines }, () => ({})); let lineRoll = -Infinity;
    const hS = () => body.h * meScreenK();
    meWorldLayer(at0, total, 20.8, (g, tm, cv) => { const h = hS();
      if (tm < Hs.ms) { const env = Math.min(1, tm / 90) * (1 - G.clamp01((tm - (Hs.ms - 160)) / 160)), c = meToScreen(body);
        G.drawHitDim(g, cv, c, h, Hs.dim * env);
        if (tm - lineRoll > 60) { lineRoll = tm; G.rollSpeedLines(lines); }
        G.drawSpeedLines(g, cv, c, h, lines, (Hs.lineAlpha ?? .4) * env); return; }
      const u = tm - Hs.ms, dimOut = 1 - G.clamp01(u / 120);
      if (dimOut > 0) { g.globalCompositeOperation = "source-over"; g.fillStyle = `rgba(14,8,26,${Hs.dim * .75 * dimOut})`; g.fillRect(0, 0, cv.width, cv.height); }
      const tailU = Math.max(0, u - L.trailMs), headU = Math.min(u, flyEnd);
      if (headU > tailU) { const pts = []; for (let i = 0; i <= 12; i++) pts.push(meToScreen(flightAt(tailU + (headU - tailU) * (i / 12)))); G.drawJetTrail(g, pts, h, L.trailAlpha); }
      for (const a of L.rings) { const u0 = a * L.edgeMs; G.drawAirRing(g, meToScreen(flightAt(u0)), dir, h, (u - u0) / L.ringMs); } });
    meWorldLayer(at0, total, 22, (g, tm) => G.drawImpact(g, meToScreen(hit), hS(), cfg.impact, tm));
  }
  onFreeze && onFreeze();
  // the release: the camera back out, a kick of the board, the heavy swing
  wait(Hs.ms).then(() => { sfx("koswing", .5); FCAM.to(saved, L.zoomOutMs, EASE.outCubic).catch(() => {}); if (L.kick) shake(L.kick.px, L.kick.ms).catch(() => {}); });
  await tween(total, EASE.lin, (k) => { const tm = k * total;
    if (tm < Hs.ms) {   // the freeze: shaken in place, strobing white
      const kk = tm / Hs.ms, amp = body.h * (Hs.shake[0] + (Hs.shake[1] - Hs.shake[0]) * kk);
      const strobe = tm < Hs.strobeUntilMs && Math.floor(tm / Hs.strobeMs) % 2 === 0;
      place({ x: body.x + Math.sin(tm * Hs.shakeHz) * amp, y: body.y + Math.cos(tm * Hs.shakeHz * 1.7) * amp * .35 }, 0, strobe ? "brightness(2.6) saturate(0.2)" : ""); return; }
    const u = tm - Hs.ms;
    if (u <= flyEnd) place(flightAt(u), L.spinDeg * (u / L.edgeMs), ""); else copy.set({ opacity: 0 }); });
  C.fly = { copy, side, h: body.h };
}
// the game's way back: the page's odReturn on the world-space copy; the KO fall is the target's own sprite_ko (cfg.posesOnce)
async function odReturnG(C, t) {
  const F = C.fly; if (!F) return slide(t, 0, 600, 0, EASE.sine);
  const { copy, side, h } = F;
  await wait(tv(C, "offMs"));
  const from = { x: FCAM.x - side * (W / 2 / FCAM.z + h), y: OY(t) - h * 1.1 }, land = { x: t.x, y: t.y }, ms = tv(C, "backMs"), turns = tv(C, "spins"), arc = tv(C, "arc");
  const dx = land.x - from.x, b1 = { x: from.x + dx * tv(C, "bounceAt"), y: land.y }, b2 = { x: from.x + dx * .9, y: land.y };
  const msA = ms, msB = ms * .32, msC = tv(C, "skidMs"), allMs = msA + msB + msC, dSc = t.s * .5 * tv(C, "dustSc");
  let spent = 0;
  const rotAt = (el) => -side * turns * 360 * (1 - EASE.outCubic(Math.min(1, el / allMs)));
  const put = (x, feetY, rot) => copy.set({ x, y: feetY, h, rot, opacity: 1, filter: "" });
  const ko = tv(C, "koLand") === 0 && mePoseOnce(t, "ko");   // the fall plays once from here, on the copy and (hidden) on her target
  if (ko) copy.pose = "ko";
  sfx("koswing", .45, 1.15);
  await tween(msA, EASE.in, (k) => { const x = lerp(from.x, b1.x, k), fy = lerp(from.y, b1.y, k) - Math.sin(k * Math.PI) * h * arc; put(x, fy, rotAt(k * msA)); });
  spent = msA;
  sfx("blowL", .6, .8); sfx("earth2", .45); shake(6, 220).catch(() => {});
  odDust(b1, side, dSc); odDust({ x: b1.x - side * 22, y: b1.y + 3 }, -side, dSc * .75, .8);
  await tween(msB, EASE.lin, (k) => { const x = lerp(b1.x, b2.x, k), fy = land.y - Math.sin(k * Math.PI) * h * arc * .3; put(x, fy, rotAt(spent + k * msB)); });
  spent += msB;
  sfx("earth2", .4, 1.1); odDust(b2, side, dSc * .85);
  // the page drops a puff each time the EASED skid passes another puffMs (dense at first, sparser as it slows); the game's dry
  // run does not step a lone tween frame by frame, so the same moments are scheduled: eased k = n * puff / msC
  const puff = tv(C, "puffMs");
  for (let n = 0; n * puff / msC < .92; n++) { const k = n * puff / msC, tau = msC * (1 - Math.cbrt(1 - k));
    wait(tau).then(() => odDust({ x: lerp(b2.x, land.x, k) - side * 10, y: land.y + 2 }, side, dSc * lerp(.8, .45, k), lerp(.9, .5, k))); }
  await tween(msC, EASE.outCubic, (k) => { put(lerp(b2.x, land.x, k), land.y, rotAt(spent + k * msC) * (1 - k)); });
  setPos(t, 0, 0); t.el.style.opacity = 1; copy.remove(); C.fly = null;
  if (ko) { sfx("blowL", .55, .7); return; }
  hitReact(t, "strong");
  await tween(360, EASE.outBack, (k) => { t.kx = lerp(1.15, 1, k); t.ky = lerp(.82, 1, k); setPos(t, 0, 0); });
  t.kx = t.ky = 1; holdHurt(t, false);
}

def("fury_od", { boss: "od", status: "round 7 · needs review", icon: "deva_fury", name: "Fists of Fury · Overdrive", tag: "Round end · one creature · lowest HP % · Crush · Execute",
  changes: [
    { id: "od-r7", re: "Use the defeat sprite during the tumble as well, if it is wired, same logic; keep the current teleport timing",
      text: "The target now tumbles back in its KO sprite too: the fall plays once as it comes in, then it stays down through the bounce, the hop and the skid, and lands already lying in the KO pose. A creature with no KO sprite tumbles in its idle art and gets the squash, as before. Deva still blinks home after the target lands." },
    { id: "od-r6", re: "Land back in their defeat sprite if they have one, else keep this; Guilty Gear dust on the ground where they bounce as they tumble back, to show them sliding",
      text: "The way back now bounces: a long tumbling arc, a hard bounce off the ground, a short hop, then a skid to its spot, with dash-smoke dust at each contact and puffs trailing along the skid. It lands in its KO sprite (all four party members have one) and holds it until Deva is home; a creature with no KO sprite gets the old squash. A setting switches the KO landing off so you can see that fallback." },
    { id: "od-r5", re: "Always: the target flies off the screen and tumbles back in, KO or not; no KO / survives check",
      text: "One ending now: the final punch always sends the target off the right edge, and after the camera is home it always flies back in from the left edge, tumbling, and lands on its spot. The KO / Survives option and the KO beam are gone. In the game a KO'd target lands first, then its usual defeat plays." },
    { id: "od-r4", re: "Survives: the sprite actually flies off the right edge; after the camera pans back it flies in from the LEFT edge (a full loop round the world), tumbling, instead of sliding back in place",
      text: "Survives now keeps flying until the whole sprite has left the right edge of the frame. The camera and the field come home first; then the target comes flying in from the left edge on an arc, tumbling end over end, and lands on its own spot with dust both ways, a thump and a squash. No slide back. KO is unchanged." },
    { id: "od-r3", re: "Blur the background and a fake parallax seamless background moving so the target looks forced back; Guilty Gear dust clouds for motion; on the final punch the target flies off the side of the screen, Smash Bros KO style (King Gorger's defeat for reference)",
      text: "During the barrage a fake parallax background now streams past behind the pair, three seamless layers at different speeds (her arena floor, blurred and mirrored so it tiles; dust smears; bright streaks), over the blurred field, while the target is driven back. Guilty Gear dash-smoke clouds kick up at the target's feet and behind her all the way. The final punch now launches the target with King Gorger's own Smash KO: the game's defeat style \"launched\" (defeat-styles.js, drawn by defeat-fx.js), with its config and drawing code read straight from the repo, so the freeze (camera punch-in, white strobe, dim, drawn speed lines), the spinning flight off the screen edge, the jet trail, the air rings and the colour beam are the game's. New select \"The target\": KO'd (the beam) or survives (no beam; it tumbles back in from the same edge and lands with a skid and dust)." },
    { id: "od-r2", re: "Black dim not red; the barrage fans out in a smaller cone like before; fade out everyone but caster and target; teleport in front of the target first like Fists of Focus; a longer barrage; horizontal speed lines + blurred background while the target is pushed back",
      text: "Black dim, the others fade out, the Fists of Focus teleport, the narrow ±24° cone through the target for 4.2 s while it is pushed back 170 px, the field blurred under horizontal speed lines; the r9 bar fires first." },
    { id: "od-r1", re: "Initial version 1 fits; increase its budget and add FX so it lives up to a finishing move (12-04)",
      text: "Built on the recovered v1 rush aimed at one target, with a surge, a silent wind-up and the giant fist." }],
  intro: "Her Overdrive bar is full: at round end it fires and the world drops into black. Everyone but Deva and her target fades away. A red-gold sun swells in her fist, she blinks out and reappears right in front of the weakest party member, and erupts: a narrow cone of fists pours through the target, on and on, and the world itself rushes past behind them as the target is driven back across the floor, dust clouds tearing up at its feet. She draws back in silence, then one colossal fist lands: everything freezes on the hit, and the target is launched off the edge of the screen like a Smash KO. If that took it out, the edge erupts in the colour beam; if it held on, it tumbles back in and slams down. On a target in Crisis a second, darker blow lands inside the freeze (Execute).",
  rules: "Damage preview: 93, 60% as 12 cues during the barrage (the game's Chain 12), the rest on the giant fist. The launch flight is King Gorger's defeat style (\"launched\", defeat-styles.js) with the game's own config and drawing, without its beam: the target always flies off the right edge and tumbles back in from the left, KO or not; a KO'd target's usual defeat plays after it lands. The Overdrive bar is the game's CSS and padlock (cast-bar.js, r9). FX: the game's clips, Guilty Gear dash smoke, pixelfx fu/solar-charge (recoloured), impacts/crit-hit and impacts/ground-slam.",
  tune: [TO("tgt", "Target (the lowest HP % player)", FF_NAMES, Math.max(0, FF_NAMES.indexOf("Keren"))),
    TO("crisis", "Target in Crisis", ["No", "Yes: Execute (x2)"], 0),
    T("dmg", "Damage preview", 93, 20, 200, 1), T("barSc", "Overdrive bar size (x)", 1.15, .6, 2, .05), T("barHold", "Bar shown full before it fires (ms)", 450, 0, 1200, 25),
    T("dim", "Black dim (0 to 1)", .55, 0, .9, .05), T("fadeMs", "Others fade out (ms)", 450, 100, 1200, 25), T("surge", "Overdrive surge (ms)", 1000, 400, 2000, 50),
    T("tp", "Teleport squeeze (ms)", 220, 80, 600, 10), T("zoom", "Camera on the pair (x)", 1.3, 1, 1.8, .05), T("zoomMs", "Zoom-in time (ms)", 420, 100, 1200, 25),
    T("dur", "Barrage length (ms)", 4200, 1500, 8000, 100), T("rate", "A fist every (ms)", 16, 6, 60, 1), T("cone", "Cone half-angle (deg)", 24, 6, 60, 1),
    T("aim", "Fists that land on the target (%)", 35, 0, 100, 5), T("size", "Fist size at launch (px)", 96, 40, 200, 4), T("grow", "Fists grow in flight (x)", 1.6, 1, 3, .05),
    T("flight", "Fist flight (ms)", 300, 100, 700, 10), T("push", "Target pushed back over the barrage (px)", 170, 0, 400, 10), T("blur", "Background blur (px)", 3.5, 0, 10, .25),
    T("par", "Parallax background strength (0 to 1)", .85, 0, 1, .05), T("parSpeed", "Parallax speed (px per ms, near layer x2.6)", .9, .1, 3, .05),
    T("dustEvery", "A dust cloud every (ms)", 170, 60, 500, 10), T("dustSc", "Dust cloud size (x)", 1, .3, 2.5, .05),
    T("lines", "Speed lines", 110, 0, 200, 5), T("jab", "Her punch shake (px)", 4, 0, 14, 1), T("jolt", "Camera jolt (px)", 4, 0, 12, 1),
    T("windMs", "Silent wind-up (ms)", 650, 250, 1400, 25), T("pull", "Wind-up pull-back (px)", 60, 0, 140, 5),
    T("bigFist", "Giant fist size (px)", 230, 120, 460, 10), T("bigMs", "Giant fist flight (ms)", 150, 60, 400, 10),
    T("stop", "Anime impact frame before the freeze (ms)", 120, 0, 400, 10), T("shakePx", "Hit shake (px)", 14, 0, 30, 1),
    T("critSc", "Crit burst size (x)", 1.2, .4, 2.5, .05), T("slamSc", "Ground slam size (x)", 1, .3, 2, .05),
    TO("koLand", "Lands in", ["Its KO sprite (when it has one)", "Its idle (no KO sprite)"], 0), T("bounceAt", "First bounce (x of the way back)", .7, .4, .9, .05), T("skidMs", "Skid to its spot (ms)", 420, 150, 1000, 10),
    T("puffMs", "Skid dust: a puff every (ms)", 70, 30, 200, 5), T("dustSc", "Dust size (x)", 1, .4, 2, .05),
    T("offMs", "Off screen after the camera is home (ms)", 150, 0, 1200, 25), T("backMs", "Flight back in from the left, to the first bounce (ms)", 750, 300, 1600, 25),
    T("spins", "Tumbles on the way back (turns)", 2, 0, 5, .25), T("arc", "Arc height (x its height)", .5, 0, 1.5, .05)],
  beats: [
    inForm("fury"),
    { name: "Overdrive fires", note: "the r9 bar, full, fires: shackle opens, the bar fades", run: async (C) => {
      if (IN_GAME) return;   // the game's own bar fires before the action
      const D = DV(), bar = odBar(D, C); C.bar = bar;
      await wait(tv(C, "barHold"));
      sfx("odfire", .6); odBarFinish(bar);
      await wait(1150 * .5);   // the surge starts while the bar is still fading (FINISH_MS 1150)
      wait(1150 * .5).then(() => bar.remove()); } },
    { name: "Overdrive surge", note: "black dim, the others fade out, the fury sun swells in her fist", run: async (C) => {
      const D = DV(), t = ffTarget(C), ms = tv(C, "surge");
      if (!IN_GAME) odTextures();   // build the parallax strips now, off the barrage (game: cfg.parallax, before the dry run)
      fdim(tv(C, "dim"), 350, "#000").catch(() => {});
      if (IN_GAME) meBystanders(0, tv(C, "fadeMs")).catch(() => {});   // party, guests, summons, Missile Fists
      FF_PARTY().filter((a) => a !== t).forEach((a) => fadeActor(a, 0, tv(C, "fadeMs")).catch(() => {}));
      sfx("powerup", .7); sfx("bell", .4, .8);
      clip("pxfx_fury_charge", handPt(1), { scale: D.s * 1.8, blend: "screen", rate: 1733 / ms });
      if (!IN_GAME) for (const k of ["pxfx_fury_crit", "pxfx_fury_slam", "gg_dashsmoke_anim01"]) clip(k, center(D), { opacity: 0 });   // page only: warm the clips so they land on the frame
      clip("051_powerup_1", feet(D), { scale: D.s * 1.3, filter: tint(5, 6, 1.2) });
      for (let k = 0; k < 16; k++) { const a = rnd(0, Math.PI * 2), r = rnd(110, 190), c = center(D); homing("field", { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r * .7 }, handPt(1), RED, { ms: ms * .7, arc: 50, r: 3 }); }
      const ghosts = (async () => { for (let el = 0; el < ms; el += 110) { if (!FAST) barrageGhost(D, false, .3, 520); await wait(110); } })();
      await Promise.all([lean(D, -8, ms * .6, EASE.out), ghosts, wait(ms)]); } },
    { name: "Teleport in", note: "fade + squeeze out, reappear in front of the target (like Fists of Focus)", run: async (C) => {
      const D = DV(), t = ffTarget(C), x = t.x - face(D) * (wid(t) * .45 + wid(D) * .75 + 30), y = t.y + 4;
      await lean(D, 0, 120, EASE.sine);
      await devaBlink(D, x, y, { ms: tv(C, "tp") });
      const mid = { x: (x + t.x) / 2, y: (y + t.y) / 2 - hgt(t) * .4 };
      await FCAM.to({ x: mid.x, y: mid.y, z: tv(C, "zoom"), r: 0 }, tv(C, "zoomMs"), EASE.outCubic); } },
    { name: "Wind-up", note: "aura flares, the arms draw back", run: async () => { const D = DV(); sfx("powerup", .5);
      clip("051_powerup_1", feet(D), { scale: D.s * 1.2, filter: tint(5, 6, 1.1) }); await lean(D, -10, 380, EASE.out); } },
    { name: "The barrage", note: "a narrow cone through the target; the world streams past as it is driven back", gate: true, run: async (C) => {
      const D = DV(), t = ffTarget(C), dur = tv(C, "dur"), rushDmg = Math.round(tv(C, "dmg") * .6), ticks = splitTicks(rushDmg, ffStrikes(t));
      const push = tv(C, "push"), back = -face(t) * push, all = [];
      markGate(); holdHurt(t, true); rumble(true, 3);
      sfx("dash", .7);
      speedLines(true, { angle: face(D) > 0 ? 0 : Math.PI, color: "255,225,205", alpha: .55, n: tv(C, "lines") });
      all.push(ffBlur(tv(C, "blur"), 300));
      const P = FAST || IN_GAME ? null : odParallaxOn(C), pSpeed = tv(C, "parSpeed"), pOp = tv(C, "par"), streamDir = -Math.sign(back || 1);   // the world streams against the push
      if (IN_GAME) meParallaxOn({ op: pOp, speed: pSpeed, dir: streamDir, dur });
      // the push: the target slides back for the whole barrage, she glides after it, the camera and the strip follow
      const t0 = t.dx, dx0 = D.dx, dy0 = D.dy, cx0 = FCAM.x, cy0 = FCAM.y, jab = tv(C, "jab"), jabMs = 55;
      let lastU = 0, lastDust = -1e9;
      all.push(tween(dur, EASE.lin, (u) => { const g = EASE.sine(u) * .85 + u * .15, tms = u * dur, ph = tms / jabMs * Math.PI * 2, env = Math.min(1, tms / 250, (dur - tms) / 200 + .15);
        setPos(t, t0 + back * g, t.dy);
        const j = jab * env * (Math.sin(ph) * .75 + Math.sin(ph * 2.3 + 1.1) * .25);
        D.rot = 10 * Math.min(1, tms / 300) + 1.5 * env * Math.sin(ph + .6);
        setPos(D, dx0 + back * g + face(D) * j, dy0 - Math.abs(j) * .15);
        FCAM.set({ x: cx0 + back * g, y: cy0, z: FCAM.z, r: 0 });
        if (P) { const ramp = Math.min(1, tms / 300, (dur - tms) / 350); P.op = pOp * Math.max(0, ramp); P.off += streamDir * pSpeed * (tms - lastU) * (.4 + .6 * Math.min(1, tms / 600)); P.place(); }
        lastU = tms;
        if (!FAST && tms - lastDust >= tv(C, "dustEvery")) { lastDust = tms;   // Guilty Gear dash smoke: at its feet, blown back, and behind her
          clip("gg_dashsmoke_anim01", { x: OX(t) - face(t) * rnd(-10, 30), y: OY(t) + 2 }, { scale: t.s * .42 * tv(C, "dustSc") * rnd(.8, 1.2), flip: face(t) > 0, opacity: rnd(.7, 1) });
          if (Math.random() < .5) clip("gg_dashsmoke_anim01", { x: OX(D) - face(D) * wid(D) * .3, y: OY(D) + 2 }, { scale: D.s * .3 * tv(C, "dustSc"), flip: face(D) < 0, opacity: .55 }); }
      }));
      for (let k = 0; k < ticks.length; k++) { const at = dur * .05 + dur * .9 * (k + rnd(.15, .85)) / ticks.length;
        all.push(wait(at).then(() => { if (FAST) return; ggImpact(t, (face(D) > 0 ? 0 : Math.PI) + rndFx(-.3, .3), false, { big: 1 });
          if (IN_GAME) { if (k < ticks.length - 1) gameNum(t, ticks[k]); } else dmgNum(t.id, numAt(t), ticks[k], { element: "physical", cascade: (k % 4) + 1 });
          if (k % 2 === 0) hitReact(t, "normal"); })); }
      const half = tv(C, "cone") * Math.PI / 180; let i = 0, lastJolt = -1e9, lastGhost = -1e9;
      for (let el = 0; el < dur && !FAST; el += tv(C, "rate")) {
        i++; const o = { x: OX(D) + face(D) * wid(D) * rndFx(.25, .55), y: OY(D) - hgt(D) * rndFx(.4, .72) }, c = center(t);
        const base = Math.atan2(c.y - o.y, c.x - o.x), reach = Math.hypot(c.x - o.x, c.y - o.y) * rndFx(1.6, 2.2);
        if (Math.random() * 100 < tv(C, "aim")) {
          const to = { x: c.x + rndFx(-hgt(t) * .18, hgt(t) * .12), y: c.y + rndFx(-hgt(t) * .3, hgt(t) * .3) }, ms = tv(C, "flight") * .55 * rndFx(.85, 1.15);
          all.push(barrageFist("red", o, to, C, { h: tv(C, "size") * rndFx(.75, 1.1), grow: 1 + (tv(C, "grow") - 1) * .5, ms, ease: EASE.inCubic, z: 4000, trail: 3, hold: true, linger: 40 }));
          all.push(wait(ms).then(() => { if (!FAST) ggImpact(t, base, false, { big: .6 }); }));
        } else {
          const a = base + rndFx(-half, half), behind = Math.random() < .2;
          all.push(barrageFist("red", o, { x: o.x + Math.cos(a) * reach, y: o.y + Math.sin(a) * reach }, C, {
            h: tv(C, "size") * rndFx(.65, 1.15), grow: tv(C, "grow") * rndFx(.85, 1.15), ms: tv(C, "flight") * rndFx(.8, 1.2), ease: EASE.inCubic,
            z: behind ? Math.round(o.y) - 2 : 4000, peak: behind ? .6 : rndFx(.8, 1), trail: 3 }));
        }
        if (i % 4 === 0) sfx(i % 8 ? "blowA" : "blowB", .3, 1.1 + (i % 7) * .05);
        if (el - lastGhost >= 70) { lastGhost = el; barrageGhost(D, false, .35, 540); }
        if (tv(C, "jolt") && el - lastJolt > 140) { lastJolt = el; shake(tv(C, "jolt"), 110).catch(() => {}); }
        await wait(tv(C, "rate"));
      }
      await Promise.all(all); rumble(false); speedLines(false); if (P) P.box.remove(); C.t = t; } },
    { name: "Silent wind-up", note: "the noise cuts out, she draws back, the light gathers in her fist", run: async (C) => {
      const D = DV(), ms = tv(C, "windMs"), x0 = OX(D), y0 = OY(D), r0 = D.rot;
      sfx("wind", .4); sfx("powerup", .5, 1.2);
      clip("pxfx_fury_charge", handPt(1), { scale: D.s * 1.2, blend: "screen", rate: 1.7 });
      for (let k = 0; k < 12; k++) { const a = rnd(0, Math.PI * 2), r = rnd(70, 130), c = center(D); homing("field", { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r * .7 }, handPt(1), RED, { ms: ms * .8, arc: 30, r: 3 }); }
      const cam = FCAM.to({ x: FCAM.x, y: FCAM.y, z: FCAM.z * 1.12, r: 0 }, ms, EASE.sine);
      const ghosts = (async () => { for (let el = 0; el < ms; el += 70) { if (!FAST) barrageGhost(D, false, .25, 360); await wait(70); } })();
      await Promise.all([tween(ms, EASE.outCubic, (u) => { D.rot = lerp(r0, -18, u); D.kx = lerp(1, 1.07, u); D.ky = lerp(1, .94, u);
        setPos(D, x0 - face(D) * tv(C, "pull") * u - D.x, y0 - D.y); }), cam, ghosts]);
      await wait(80); } },
    { name: "The giant fist + launch", note: "lunge, impact frame, King Gorger's Smash freeze, launched off the screen (off the right edge)", run: async (C) => {
      const D = DV(), t = C.t || ffTarget(C), x0 = OX(D), y0 = OY(D), r0 = D.rot, c = center(t), rest = tv(C, "dmg") - Math.round(tv(C, "dmg") * .6), ko = false;
      sfx("swing", .8); sfx("blowL", .5, .8);
      speedLines(true, { vp: FCAM.screen(c), color: "255,215,190", alpha: .75, n: 140 });
      const lunge = tween(120, EASE.outExpo, (u) => { D.rot = lerp(r0, 20, u); D.kx = lerp(1.07, .93, u); D.ky = lerp(.94, 1.06, u); setPos(D, x0 + face(D) * 70 * u - D.x, y0 - D.y); });
      (async () => { for (let el = 0; el < 120; el += 20) { await wait(20); if (!FAST) barrageGhost(D, false, .45, 500); } })();
      await Promise.all([lunge, barrageFist("red", handPt(1), c, C, { h: tv(C, "bigFist"), grow: 1.25, ms: tv(C, "bigMs"), ease: EASE.inCubic, z: 4100, trail: 5, hold: true, linger: 60 + tv(C, "stop") })]);
      sfx("blowL", 1); sfx("break", .55, .9);
      if (tv(C, "stop")) await impactFrame([t], tv(C, "stop") / 2);
      speedLines(false);
      flash("#fff", .55, 20, 280).catch(() => {}); shake(tv(C, "shakePx"), 420).catch(() => {}); chroma(6, 220, 1.35).catch(() => {});
      clip("pxfx_fury_crit", c, { scale: t.s * .8 * tv(C, "critSc"), flip: face(D) < 0 });
      clip("pxfx_fury_slam", feet(t), { scale: t.s * .9 * tv(C, "slamSc") });
      ring(feet(t), { rgb: RED, r1: 280, ms: 620 });
      if (IN_GAME) gameNum(t, rest); else dmgNum(t.id, numAt(t), rest, { element: "physical" });
      tween(240, EASE.outCubic, (u) => { D.kx = lerp(.93, 1, u); D.ky = lerp(1.06, 1, u); setPos(D, D.dx, D.dy); }).catch(() => {});
      if (FAST) return;
      await (IN_GAME ? odLaunchG : odLaunch)(C, t, D, { ko, onFreeze: () => {
        if (!ffCrisis(C, t)) return;   // Execute: a second, darker blow lands inside the freeze
        wait(330).then(() => { sfx("blowL", 1, .75); sfx("crash", .5); flash("#5a0006", .5, 20, 320).catch(() => {});
          clip("pxfx_fury_crit", c, { scale: t.s * 1.05 * tv(C, "critSc"), flip: face(D) > 0, filter: "brightness(.9) saturate(1.6)" });
          if (!IN_GAME) dmgNum(t.id, numAt(t), tv(C, "dmg"), { element: "physical" }); }); } });
      await wait(300); } },
    { name: "Restore", note: "the blur and dim lift, the others fade back in, the camera eases out; then the target flies back in from the far edge, tumbling", run: async (C) => {
      const t = C.t || ffTarget(C), ko = false;
      ffBlur(0, 500).catch(() => {}); fdim(0, 500).catch(() => {});
      FF_PARTY().filter((a) => a !== t).forEach((a) => fadeActor(a, 1, 500).catch(() => {}));
      if (IN_GAME) meBystanders(1, 500).catch(() => {});
      FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 650, EASE.outCubic).catch(() => {});
      await wait(650); if (!ko) await (IN_GAME ? odReturnG : odReturn)(C, t); } },
    { name: "Blink home", note: "she fades out and reappears at her spot", run: async (C) => {
      const D = DV(); D.kx = D.ky = 1; await lean(D, 0, 200, EASE.sine); await devaBlink(D, D.x, D.y, { ms: 220 }); await wait(400);
      // a survivor stands back up; a KO'd target stays down (the game's defeat plays next)
      if (IN_GAME) { const t = C.t; if (t && t.pose === "ko" && !meWillKO(t)) t.pose = null; } else FF_PARTY().forEach((a) => odKoPose(a, false)); } },
  ] });
// the page reset also clears the field blur and the strip
var resetExtra = function () { try { FF_PARTY().forEach((a) => odKoPose(a, false)); } catch (e) {} const f = $("fieldgl"); if (f) f.style.filter = ""; const p = document.getElementById("odpar"); if (p) p.remove(); };
