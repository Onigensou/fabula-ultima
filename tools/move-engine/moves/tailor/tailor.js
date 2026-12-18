// ═════════ Tailor (custom class). Loads after head.js. HOST-NEUTRAL (move-engine).
// Eight moments: Taking Measurement (pick the Model), the Measured mark, the rider hit, the Life Thread (Shared Attribution),
// Dance of the Marionette, Down to Size, Extra Spindle, and the IP cover of Our Bond Is Unbreakable.
// Palette: thread rose + gold needle + pale cloth + tailor's chalk. No text, no cut-ins.
const TL_ROSE = "222,72,112", TL_GOLD = "242,204,96", TL_CLOTH = "250,240,226", TL_CHALK = "235,235,245";
const TL = () => WA();                                                  // the Tailor
const tlModel = () => (TF_PAGE ? ACT.zarg : moveTarget(0)) || ACT.zarg;  // the Model (an ally)
const tlFoe = (i = 0) => (TF_PAGE ? [ACT.orc, ACT.orcB, ACT.orcC][i] : moveTarget(i)) || ORC;
const tlSI = (name, run) => (TF_PAGE ? [{ name: "Stand-in · " + name, note: "not part of the animation", run }] : []);
const tlChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const tlWaist = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .42 });
const tlHead = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .92 });
const tlHand = (a) => ({ x: OX(a) + face(a) * wid(a) * .32, y: OY(a) - (a.lift || 0) - hgt(a) * .6 });
function tlReset(a) { if (!a) return; a.el.style.opacity = 1; a.media.style.filter = ""; a.rot = 0; a.kx = 1; a.ky = 1; a.lift = 0; setPos(a, a.dx, a.dy); }
const tlResetAll = () => [ACT.hina, ACT.zarg, ACT.keren, ACT.blanche, ACT.orc, ACT.orcB, ACT.orcC].forEach(tlReset);
// a point on a sagging (or arching) curve from A to B; sag < 0 arches up
const tlCurve = (A, B, v, sag) => ({ x: lerp(A.x, B.x, v), y: lerp(A.y, B.y, v) + Math.sin(v * Math.PI) * sag });
// a thread from A to B that grows in over `grow` ms, holds, and fades to `rest` alpha (a faint link) before it ends
function tlThread(A, B, { life = 1200, grow = 260, rgb = TL_ROSE, w = 2.2, sag = -40, rest = 1, layer = "hit", wobble = 3 } = {}) {
  addP(layer, { x: A.x, y: A.y, life, draw: (c, p, u) => { const ms = u * life, g = Math.min(1, ms / grow), al = Math.min(1, (life - ms) / 260) * (ms < life * .6 ? 1 : lerp(1, rest, (ms - life * .6) / (life * .4)));
    c.strokeStyle = `rgba(${rgb},${.95 * al})`; c.lineWidth = w; c.beginPath(); const n = 24;
    for (let i = 0; i <= n * g; i++) { const v = i / n, q = tlCurve(A, B, v, sag); i ? c.lineTo(q.x, q.y + Math.sin(v * 18 + ms / 60) * wobble * (1 - g * .7)) : c.moveTo(q.x, q.y); } c.stroke();
    c.strokeStyle = `rgba(255,255,255,${.35 * al})`; c.lineWidth = w * .4; c.stroke(); } });
}
// a stitched zig-zag from A to B drawn in over `ms` (needle at the head of it)
function tlStitch(A, B, { ms = 320, n = 7, amp = 10, rgb = TL_ROSE, life = 900, w = 2.6, needle = true } = {}) {
  const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  const pts = []; for (let i = 0; i <= n * 2; i++) { const v = i / (n * 2), s = i === 0 || i === n * 2 ? 0 : (i % 2 ? 1 : -1); pts.push({ x: A.x + dx * v + nx * amp * s, y: A.y + dy * v + ny * amp * s }); }
  addP("hit", { x: A.x, y: A.y, life, draw: (c, p, u) => { const t = u * life, g = Math.min(1, t / ms), al = Math.min(1, (life - t) / 240), k = g * (pts.length - 1), m = Math.floor(k);
    c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = w; c.lineJoin = "round"; c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i <= m; i++) c.lineTo(pts[i].x, pts[i].y);
    const h = m < pts.length - 1 ? { x: lerp(pts[m].x, pts[m + 1].x, k - m), y: lerp(pts[m].y, pts[m + 1].y, k - m) } : pts[pts.length - 1]; c.lineTo(h.x, h.y); c.stroke();
    if (needle && g < 1) { const an = Math.atan2(dy, dx); c.save(); c.translate(h.x, h.y); c.rotate(an); c.strokeStyle = `rgba(${TL_GOLD},1)`; c.lineWidth = 2.4; c.beginPath(); c.moveTo(-14, 0); c.lineTo(8, 0); c.stroke(); c.restore(); glow(c, h.x, h.y, 14, TL_GOLD, .7); } } });
}
// a gold pin glint (a four-point star)
function tlGlint(pt, { s = 1, ms = 520, rgb = TL_GOLD } = {}) {
  addP("hit", { x: pt.x, y: pt.y, life: ms, draw: (c, p, u) => { const k = Math.sin(u * Math.PI), r = 22 * s * k; glow(c, p.x, p.y, 26 * s * k, rgb, .8);
    c.fillStyle = `rgba(255,250,230,${k})`; c.beginPath(); c.moveTo(p.x, p.y - r); c.lineTo(p.x + r * .18, p.y - r * .18); c.lineTo(p.x + r, p.y); c.lineTo(p.x + r * .18, p.y + r * .18);
    c.lineTo(p.x, p.y + r); c.lineTo(p.x - r * .18, p.y + r * .18); c.lineTo(p.x - r, p.y); c.lineTo(p.x - r * .18, p.y - r * .18); c.closePath(); c.fill(); } });
}
// a chalk X with a pin, drawn at (x, y); al = alpha
function tlDrawX(c, x, y, s, al) { const r = 11 * s; c.lineCap = "round"; c.strokeStyle = `rgba(${TL_CHALK},${al})`; c.lineWidth = 4.5 * s;
  c.beginPath(); c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.moveTo(x + r, y - r); c.lineTo(x - r, y + r); c.stroke();
  c.fillStyle = `rgba(${TL_GOLD},${al})`; c.beginPath(); c.arc(x + r * .9, y - r * 1.1, 3.2 * s, 0, 7); c.fill(); c.strokeStyle = `rgba(200,200,210,${al})`; c.lineWidth = 1.6 * s; c.beginPath(); c.moveTo(x + r * .9, y - r * 1.1); c.lineTo(x + r * .2, y - r * .2); c.stroke(); }

// ───────── 1. Taking Measurement
def("tl_measure", { status: "approved", who: "hina", boss: "tlr", side: "ally", foes: 1, name: "Taking Measurement", icon: "ic_measure", tag: "Equipment action · 20 MP · one ally you can see becomes your Model",
  intro: "Hina flicks a measuring tape. It unspools in an arc to Zarg and wraps his chest twice, fast. A gold pin glints on his chest, and a rose thread is left tying the two of them. It fades to a faint link.",
  rules: "The ◆ beat is the pin: the Model is set there. In the game the lasting link is the Model chip on both party cards and a status icon, not a line drawn for the whole battle (decision on the plan page).",
  tune: [T("fly", "Tape flight (ms)", 360, 200, 700, 10), T("wrap", "Each wrap (ms)", 170, 90, 360, 10), T("hold", "Thread hold (ms)", 700, 200, 1400, 20)],
  beats: [
    { name: "The tape", note: "the tape unspools from Hina's hand to Zarg in an arc", run: async (C) => { tlResetAll(); const a = TL(), m = tlModel(), A = tlHand(a), B = tlChest(m), ms = tv(C, "fly"), life = ms + 2 * tv(C, "wrap") + 500;
      sfx("SE_manto", .4); await lean(a, -8 * face(a), 120); lean(a, 0, 220).catch(() => {});
      addP("hit", { x: A.x, y: A.y, life, draw: (c, p, u) => { const t = u * life, g = Math.min(1, t / ms), al = Math.min(1, (life - t) / 220), n = 30;
        const P = []; for (let i = 0; i <= n * g; i++) P.push(tlCurve(A, B, i / n, -70));
        if (P.length < 2) return; c.lineCap = "butt"; c.strokeStyle = `rgba(${TL_GOLD},${al})`; c.lineWidth = 9; c.beginPath(); P.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y))); c.stroke();
        c.strokeStyle = `rgba(${TL_CLOTH},${al})`; c.lineWidth = 6; c.stroke();
        c.strokeStyle = `rgba(90,60,30,${.9 * al})`; c.lineWidth = 1.4; for (let i = 1; i < P.length; i += 2) { const q = P[i], r = P[i - 1], an = Math.atan2(q.y - r.y, q.x - r.x) + Math.PI / 2; c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x + Math.cos(an) * (i % 6 === 1 ? 4 : 2.5), q.y + Math.sin(an) * (i % 6 === 1 ? 4 : 2.5)); c.stroke(); } } });
      await wait(ms); } },
    { name: "Two wraps", note: "the tape loops round his chest twice", run: async (C) => { const m = tlModel(), W = tv(C, "wrap");
      for (let k = 0; k < 2; k++) { const P = k ? tlChest(m) : tlWaist(m), R = wid(m) * .62; sfx("Twine", .28, 1.2 + k * .15);
        addP("hit", { x: P.x, y: P.y, life: W + 700, draw: (c, p, u) => { const t = u * (W + 700), g = Math.min(1, t / W), al = Math.min(1, (W + 700 - t) / 300);
          c.strokeStyle = `rgba(${TL_GOLD},${al})`; c.lineWidth = 7; c.beginPath(); c.ellipse(p.x, p.y, R, R * .26, 0, Math.PI * .5, Math.PI * .5 + g * Math.PI * 2); c.stroke();
          c.strokeStyle = `rgba(${TL_CLOTH},${al})`; c.lineWidth = 4; c.stroke(); } });
        squash(m, 1.04, .97, W * .6).then(() => squash(m, 1, 1, 120)).catch(() => {}); await wait(W); } } },
    { name: "The pin", gate: true, note: "a gold pin glints on his chest; the rose thread stays and fades to a faint link", run: async (C) => { const a = TL(), m = tlModel(); markGate();
      sfx("Bell3", .38); tlGlint(tlChest(m), { s: m.s * .9 }); flashActor(m, "#ffd98a", 320).catch(() => {});
      tlThread(tlHand(a), tlChest(m), { life: 520 + tv(C, "hold"), grow: 220, sag: -46, rest: .25 }); twinkles(tlChest(m), { n: 5, r: 26 * m.s, rgb: TL_ROSE });
      await wait(520 + tv(C, "hold")); } },
  ] });

// ───────── 2. The Measured mark
def("tl_mark", { status: "approved", who: "hina", boss: "tlr", foes: 1, name: "Measured · the mark", icon: "ic_measure", tag: "Cue · an enemy damages the Tailor or the Model · it becomes the marked foe",
  intro: "The foe's hit lands on Zarg. A chalk-white tailor's X with a gold pin flies off him to the attacker and sticks on its chest, then fades. The X is the target of the Taking Measurement rider.",
  rules: "Kept small: it can play every round. It plays only when the mark moves to a new foe, not when the same foe hits again. In the game the lasting reminder is a status icon on the foe (no drawn X for the whole battle).",
  tune: [T("fly", "X flight (ms)", 300, 160, 600, 10), T("stick", "Stuck hold (ms)", 380, 150, 900, 10)],
  beats: [
    ...tlSI("the foe's hit on Zarg", async (C) => { tlResetAll(); const m = tlModel(); sfx("SE_BTL_HitBlowM", .4); clip("001_hit_physical", center(m), { scale: m.s }); hitReact(m, "normal"); gameNum(m, 28); await wait(260); }),
    { name: "Chalk the attacker", gate: true, note: "a chalk X with a pin flies from Zarg and sticks on the foe", run: async (C) => { const m = tlModel(), t = tlFoe(), A = tlChest(m), B = tlChest(t), F = tv(C, "fly"), S = tv(C, "stick"), life = F + S + 260;
      markGate(); sfx("SE_SWINGA", .3, 1.3);
      addP("hit", { x: A.x, y: A.y, life, draw: (c, p, u) => { const ms = u * life, g = Math.min(1, ms / F), q = tlCurve(A, B, EASE.sine(g), -60), al = ms < F + S ? 1 : 1 - (ms - F - S) / 260, sp = g < 1 ? ms / 40 : 0;
        c.save(); c.translate(q.x, q.y); c.rotate(g < 1 ? sp : 0); tlDrawX(c, 0, 0, t.s * (g < 1 ? .8 : 1), al); c.restore(); if (g >= 1) glow(c, q.x, q.y, 22 * t.s, TL_CHALK, .3 * al); } });
      await wait(F); sfx("Knock", .3); dustBurst(B, { n: 6, s: t.s * .5, rgb: TL_CHALK }); await wait(S + 260); } },
  ] });

// ───────── 3. The rider hit
def("tl_rider", { status: "approved", who: "hina", boss: "tlr", foes: 1, name: "Measured · the rider hit", icon: "ic_measure", tag: "Cue · the Tailor or the Model hits the marked foe · + (SL + Bond) damage",
  intro: "Hina's attack lands on the marked foe. Right on the impact a quick rose stitch zig-zags across it, the chalk X flashes, and the extra damage is part of the one damage number.",
  rules: "Rides on top of the normal attack or spell hit, once per hit. No second number: the bonus is inside the hit's own number.",
  tune: [T("st", "Stitch (ms)", 200, 100, 400, 10), T("n", "Stitch points", 5, 3, 9, 1)],
  beats: [
    ...tlSI("Hina's weapon attack", async (C) => { tlResetAll(); const a = TL(), t = tlFoe(); await stepIn(a, t, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(t), { scale: t.s }); hitReact(t, "normal"); }),
    { name: "The stitch", gate: true, note: "a rose zig-zag across the target on the impact; the X flashes", run: async (C) => { const t = tlFoe(), c0 = center(t), w = wid(t) * .55; markGate();
      sfx("Twine", .3, 1.4); tlStitch({ x: c0.x - w, y: c0.y + w * .35 }, { x: c0.x + w, y: c0.y - w * .35 }, { ms: tv(C, "st"), n: tv(C, "n"), amp: 9 * t.s, life: tv(C, "st") + 260 });
      const X = tlChest(t); addP("hit", { x: X.x, y: X.y, life: 360, draw: (c, p, u) => { tlDrawX(c, p.x, p.y, t.s * (1 + .3 * Math.sin(u * Math.PI)), 1 - u); glow(c, p.x, p.y, 30 * t.s, TL_ROSE, .5 * (1 - u)); } });
      if (TF_PAGE) gameNum(t, 31); await wait(tv(C, "st") + 120); } },
    ...tlSI("back home", async (C) => { await backHome(TL(), { quiet: true }); }),
  ] });

// ───────── 4. Shared Attribution: the Life Thread
def("tl_thread", { status: "approved", who: "hina", boss: "tlr", foes: 1, name: "Shared Attribution · Life Thread", icon: "ic_shared", tag: "Reaction · a foe's damage would hit you or your Model · 1 IP · −SL, then split evenly",
  intro: "The foe swings at Zarg. Before it lands, a gold needle with rose thread zips from Hina to Zarg and stitches a zig-zag between them. The hit lands and both of them flinch at once, each taking half.",
  rules: "The ◆ beat is the hit: both numbers land together. The stitch is kept short because it plays inside an enemy's turn. The IP prompt shows before this (the game's own prompt).",
  tune: [T("st", "Stitch (ms)", 300, 160, 600, 10), T("n", "Stitch points", 6, 3, 10, 1), T("amp", "Zig-zag width (px)", 12, 4, 24, 1)],
  beats: [
    ...tlSI("the foe steps in at Zarg", async (C) => { tlResetAll(); const t = tlFoe(), m = tlModel(); await stepIn(t, m, 380, "DashA"); await lean(t, 10 * face(t), 120); }),
    { name: "Sew the Life Thread", note: "needle + thread from Hina to Zarg, a zig-zag stitch between them", run: async (C) => { const a = TL(), m = tlModel(), S = tv(C, "st");
      sfx("Twine", .32, 1.25); flashActor(a, "#ff9ab8", 240).catch(() => {});
      tlStitch(tlChest(a), tlChest(m), { ms: S, n: tv(C, "n"), amp: tv(C, "amp"), life: S + 700 });
      tlThread(tlChest(a), tlChest(m), { life: S + 700, grow: S, sag: 0, rest: .4, w: 1.4, wobble: 0 }); await wait(S); } },
    { name: "Split", gate: true, note: "the hit lands; both flinch at once, half each", run: async (C) => { const a = TL(), m = tlModel(), t = tlFoe(); markGate();
      sfx("SE_BTL_HitBlowM", .42); clip("001_hit_physical", center(m), { scale: m.s }); hitReact(m, "normal"); hitReact(a, "normal"); flashActor(a, "#ff9ab8", 260).catch(() => {});
      tlGlint({ x: (OX(a) + OX(m)) / 2, y: (tlChest(a).y + tlChest(m).y) / 2 }, { s: .7, rgb: TL_ROSE, ms: 360 });
      if (TF_PAGE) { gameNum(m, 21); gameNum(a, 21); } lean(t, 0, 120).catch(() => {}); await wait(420); } },
    ...tlSI("the foe goes back", async (C) => { await backHome(tlFoe(), { quiet: true }); }),
  ] });

// ───────── 5. Dance of the Marionette
const tlPuppetImg = (() => { let im = null; return () => { if (!im && typeof M !== "undefined" && M.sprites && M.sprites.tailor_puppet) { im = new Image(); im.src = M.sprites.tailor_puppet; } return im; }; })();
const tlSpot = () => { const z = ACT.zarg, k = ACT.keren; return { x: (OX(z) + OX(k)) / 2 - 170, y: (OY(z) + OY(k)) / 2 + 10, s: (z.s + k.s) / 2 }; };
def("tl_marionette", { status: "approved", changes: [{ id: "r2-template", re: "marionette should be a customize placeholder template", text: "Agreed and planned: the world ships one placeholder Marionette actor (this RO sprite is its default look), and each player customizes their own through summon bindings. In the game this move draws whatever sprite the bound Marionette has." }], who: "hina", boss: "tlr", side: "ally", foes: 1, name: "Dance of the Marionette", icon: "ic_marionette", tag: "Heroic · Inventory action · 2 to 6 IP · build a soldier construct ally",
  intro: "The field dims a little. Cloth panels and spools fly in to an empty spot in the party line, and a gold needle darts through them, stitching them together into a puppet. Hina raises her hand: four gold strings run from her fingers to the puppet's control bar. It jerks upright in two stiff tugs and bows to the foes.",
  rules: "The ◆ beat is the bow: in the game the Marionette token appears there. Puppet art: Ragnarok Online's Marionette monster sprite (rendered from the RO client like our other RO monsters), shown as a still on this page; the game would use its idle / hurt / KO clips. The strings fade after the bow (no strings for the whole battle). More IP spent = more cloth panels (tune).",
  tune: [T("ip", "IP spent (cloth panels)", 4, 2, 6, 1), T("fly", "Cloth flies in (ms)", 520, 250, 900, 10), T("sew", "Needle passes (ms)", 640, 300, 1200, 20), T("tug", "Each tug (ms)", 200, 100, 400, 10), T("hold", "Hold after the bow (ms)", 600, 200, 1400, 20)],
  beats: [
    { name: "Cloth flies in", note: "the field dims; cloth panels + spools fly to the empty spot", run: async (C) => { tlResetAll(); const a = TL(), S = tlSpot(), n = tv(C, "ip"), F = tv(C, "fly");
      C.P = { al: 0, rot: -70, kx: 1, ky: 1, lift: 0, str: 0 }; fdim(.35, 320, "#1a0a14").catch(() => {}); vignette(.6, 400).catch(() => {}); sfx("SE_manto", .4); sfx("Magic2", .2);
      flashActor(a, "#ffd98a", 300).catch(() => {});
      for (let i = 0; i < n + 2; i++) { const spool = i >= n, an = (i / (n + 2)) * Math.PI * 2 + .4, R = 230, s0 = { x: S.x + Math.cos(an) * R, y: S.y - 90 + Math.sin(an) * R * .55 }, dest = { x: S.x + rnd(-18, 18) * S.s, y: S.y - 70 * S.s + rnd(-30, 30) * S.s }, rot0 = rnd(-3, 3), life = F + 700;
        addP("hit", { x: s0.x, y: s0.y, life, draw: (c, p, u) => { const ms = u * life, g = EASE.outCubic ? EASE.outCubic(Math.min(1, ms / F)) : Math.min(1, ms / F), x = lerp(s0.x, dest.x, g), y = lerp(s0.y, dest.y, g) - Math.sin(g * Math.PI) * 40, al = ms < F ? 1 : 1 - (ms - F) / 700;
          c.save(); c.translate(x, y); c.rotate(rot0 * (1 - g) + ms / 300); c.globalAlpha = al;
          if (spool) { c.fillStyle = `rgba(${TL_ROSE},1)`; c.fillRect(-9, -7, 18, 14); c.fillStyle = "rgba(150,100,60,1)"; c.fillRect(-11, -9, 22, 3); c.fillRect(-11, 6, 22, 3); }
          else { c.fillStyle = i % 2 ? `rgba(${TL_CLOTH},1)` : "rgba(200,170,190,1)"; c.strokeStyle = "rgba(120,80,90,.9)"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-16, -11); c.lineTo(15, -13); c.lineTo(17, 10); c.lineTo(-14, 12); c.closePath(); c.fill(); c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]); }
          c.restore(); c.globalAlpha = 1; } }); await wait(40); }
      await wait(F); sfx("BattleCursor_2", .3); } },
    { name: "Stitched together", note: "a gold needle darts through the pile; the puppet fades in, lying slack", run: async (C) => { const S = tlSpot(), Sw = tv(C, "sew"), P = C.P, im = tlPuppetImg();
      const H = hgt(ACT.zarg) * .95;
      // the puppet: drawn from the sprite still, state in C.P (alpha, rotation, squash, lift), anchored at its feet
      addP("hit", { x: S.x, y: S.y, life: 99999, draw: (c, p, u) => { if (C.done) return; const k = im && im.complete && im.naturalHeight ? H / im.naturalHeight : 0; c.save(); c.translate(p.x, p.y - P.lift); c.rotate(P.rot * Math.PI / 180); c.scale(P.kx, P.ky); c.globalAlpha = P.al;
        if (k) c.drawImage(im, -im.naturalWidth * k / 2, -im.naturalHeight * k, im.naturalWidth * k, im.naturalHeight * k); else { c.fillStyle = `rgba(${TL_CLOTH},1)`; c.fillRect(-20, -H, 40, H); }
        c.restore(); c.globalAlpha = 1;
        if (P.str > 0) { const a = TL(), h0 = { x: OX(a) + face(a) * wid(a) * .2, y: OY(a) - hgt(a) * 1.02 }, bar = { x: p.x, y: p.y - P.lift - H * .95 };
          for (let i = 0; i < 4; i++) { const f = { x: h0.x + (i - 1.5) * 5, y: h0.y - i * 2 }, e = { x: bar.x + (i - 1.5) * H * .14, y: bar.y + (i % 3 ? 6 : 0) }, g = P.str;
            c.strokeStyle = `rgba(${TL_GOLD},${.9 * Math.min(1, g * 1.5) * (P.strFade ?? 1)})`; c.lineWidth = 1.6; c.beginPath(); c.moveTo(f.x, f.y); const q = tlCurve(f, e, g, -30); c.quadraticCurveTo((f.x + q.x) / 2, Math.min(f.y, q.y) - 40, q.x, q.y); c.stroke(); } } } });
      const pts = 5; sfx("Twine", .3);
      for (let i = 0; i < pts; i++) { const A = { x: S.x + rnd(-30, 30) * S.s, y: S.y - rnd(20, 110) * S.s }, B = { x: S.x + rnd(-30, 30) * S.s, y: S.y - rnd(20, 110) * S.s };
        tlStitch(A, B, { ms: Sw / pts, n: 3, amp: 6, life: Sw / pts + 300, rgb: TL_ROSE }); if (i % 2 === 0) sfx("BattleCursor_2", .18, 1.3);
        tween(Sw / pts, EASE.sine, (t) => { P.al = Math.min(1, (i + t) / pts); }); await wait(Sw / pts); }
      tlGlint({ x: S.x, y: S.y - 60 * S.s }, { s: .8 }); } },
    { name: "Strings up", note: "Hina raises her hand; four gold strings run to the control bar", run: async (C) => { const a = TL(), P = C.P; sfx("Magic1", .22); liftTo(a, 6, 160).catch(() => {});
      await tween(300, EASE.out, (t) => { P.str = t; }); } },
    { name: "Two tugs", note: "it jerks upright in two stiff steps", run: async (C) => { const P = C.P, T2 = tv(C, "tug");
      sfx("Equip1", .35); await tween(T2, EASE.out, (t) => { P.rot = lerp(-70, -30, t); P.lift = Math.sin(t * Math.PI) * 14; }); shake(2, 100); await wait(90);
      sfx("Equip1", .35, 1.15); await tween(T2, EASE.outBack || EASE.out, (t) => { P.rot = lerp(-30, 0, t); P.lift = Math.sin(t * Math.PI) * 10; }); await tween(140, EASE.out, (t) => { P.kx = lerp(1.08, 1, t); P.ky = lerp(.92, 1, t); }); } },
    { name: "The bow", gate: true, note: "it bows to the foes; the token takes its place here; the strings fade", run: async (C) => { const P = C.P, S = tlSpot(); markGate();
      sfx("Success_1", .3); fdim(0, 400).catch(() => {}); vignette(0, 400).catch(() => {}); ring({ x: S.x, y: S.y }, { rgb: TL_GOLD, r0: 20, r1: 150, ms: 520, w: 5, s: S.s });
      await tween(220, EASE.out, (t) => { P.rot = lerp(0, -22, t); }); await wait(140); await tween(220, EASE.out, (t) => { P.rot = lerp(-22, 0, t); });
      liftTo(TL(), 0, 160).catch(() => {}); tween(360, EASE.sine, (t) => { P.strFade = 1 - t; }); await wait(tv(C, "hold"));
      if (TF_PAGE) { await tween(260, EASE.sine, (t) => { P.al = 1 - t; }); } C.done = true; } },
  ] });

// ───────── 6. Down to Size
function tlScissors(pt, { s = 1, life = 900, snips = 1, every = 380, flip = 1 } = {}) {
  addP("hit", { x: pt.x, y: pt.y, life, draw: (c, p, u) => { const ms = u * life, ph = ms % every, close = ph < 150 ? Math.sin((ph / 150) * Math.PI / 2) : Math.max(0, 1 - (ph - 150) / 200), n = Math.floor(ms / every);
    const open = n >= snips ? 0 : (1 - close) * .55, al = Math.min(1, ms / 140) * Math.min(1, (life - ms) / 200), L = 70 * s;
    c.save(); c.translate(p.x, p.y); c.scale(flip, 1); c.rotate(-.35); c.globalAlpha = al; glow(c, 0, 0, L * .9, TL_GOLD, .22);
    for (const sg of [1, -1]) { c.save(); c.rotate(sg * open);
      c.fillStyle = "rgba(225,230,240,1)"; c.strokeStyle = `rgba(${TL_GOLD},1)`; c.lineWidth = 2.6; c.beginPath(); c.moveTo(0, 0); c.lineTo(L, -5 * sg * s); c.lineTo(L * .15, 7 * sg * s); c.closePath(); c.fill(); c.stroke();
      c.lineWidth = 4 * s; c.beginPath(); c.ellipse(-L * .32, 8 * sg * s, 13 * s, 8 * s, 0, 0, 7); c.stroke(); c.restore(); }
    c.fillStyle = `rgba(${TL_GOLD},1)`; c.beginPath(); c.arc(0, 0, 4 * s, 0, 7); c.fill(); c.restore(); c.globalAlpha = 1; } });
}
def("tl_downsize", { status: "approved", who: "hina", boss: "tlr", foes: 1, name: "Down to Size", icon: "ic_downsize", tag: "Heroic · 20 or 40 MP, no check · one Attribute die per 20 MP drops a size (min d6)",
  intro: "Giant gold-edged scissors open beside the foe and snip once per die step. On each snip the foe takes a cloth-pale flash and squashes down a little, and a downward chevron glows over its head.",
  rules: "Snips = Attributes chosen (1 for 20 MP, 2 for 40 MP). The ◆ beat is the first snip. The foe keeps its size afterwards only on this page; in the game the lasting reminder is the status icon.",
  tune: [T("steps", "Die steps (20 MP each)", 2, 1, 2, 1), T("every", "Time per snip (ms)", 380, 240, 700, 10), T("shrink", "Squash per snip (%)", 6, 2, 12, 1)],
  beats: [
    { name: "Scissors", note: "the scissors open beside the foe", run: async (C) => { tlResetAll(); const a = TL(), t = tlFoe(), n = tv(C, "steps"), E = tv(C, "every");
      sfx("Magic1", .22); flashActor(a, "#ffd98a", 260).catch(() => {}); tlGlint(tlHand(a), { s: .6 });
      tlScissors({ x: OX(t) + wid(t) * .85, y: OY(t) - hgt(t) * .62 }, { s: t.s * 1.35, life: 260 + n * E + 300, snips: n, every: E, flip: -1 }); C.t0 = performance.now(); await wait(260 - 150 + 150); } },
    { name: "Snip", gate: true, note: "one snip per die step: a pale flash, the foe squashes down, a chevron glows", run: async (C) => { const t = tlFoe(), n = tv(C, "steps"), E = tv(C, "every"), k = tv(C, "shrink") / 100; markGate();
      for (let i = 0; i < n; i++) { sfx("Slash1", .36, 1.25); sfx("Switch1", .2); flashActor(t, "#f3e4dc", 220).catch(() => {}); shake(3, 120);
        for (let j = 0; j < 5; j++) addP("hit", { x: OX(t) + wid(t) * .55, y: OY(t) - hgt(t) * .6, vx: rnd(-.12, .05), vy: rnd(-.12, .02), g: .0006, life: 620, draw: (c, p, u) => { c.save(); c.translate(p.x, p.y); c.rotate(u * 6 + j); c.fillStyle = `rgba(${j % 2 ? TL_CLOTH : "200,170,190"},${1 - u})`; c.fillRect(-5, -3, 10, 6); c.restore(); } });
        const sx = 1 - k * (i + 1) * .6, sy = 1 - k * (i + 1); squash(t, sx, sy, 160).catch(() => {});
        const h = tlHead(t); addP("hit", { x: h.x, y: h.y - 16 * t.s, life: 520, draw: (c, p, u) => { const al = Math.sin(u * Math.PI), y = p.y + u * 18 * t.s; glow(c, p.x, y, 26 * t.s, TL_ROSE, .5 * al);
          c.strokeStyle = `rgba(255,220,230,${al})`; c.lineWidth = 4 * t.s; c.lineCap = "round"; c.beginPath(); c.moveTo(p.x - 12 * t.s, y - 6 * t.s); c.lineTo(p.x, y + 6 * t.s); c.lineTo(p.x + 12 * t.s, y - 6 * t.s); c.stroke(); } });
        await wait(E); }
      sfx("down1", .3); await bbShiver(t, 300); await wait(260); if (TF_PAGE) { await wait(300); tlReset(t); } } },
  ] });

// ───────── 7. Extra Spindle
const TL_AURAS = ["90,220,255", "255,190,80", "120,230,140", "190,140,255"];
def("tl_spindle", { status: "approved", who: "hina", boss: "tlr", side: "ally", foes: 1, name: "Extra Spindle", icon: "ic_spindle", tag: "Heroic · before or after an action · 10 MP per Spell effect copied to your Model",
  intro: "A spindle spins over Hina's head. Her buff aura (here a stand-in cyan aura) unwinds into it as thread and runs along the link to Zarg, wraps him once and he flashes the same colour. Each extra copy is one more quick thread in that effect's colour.",
  rules: "Copies = effects copied (10 MP each). Each copy uses the colour of the effect's own buff, if the game has one; the stand-in colours here are cyan, amber, green and violet. The ◆ beat is the first wrap.",
  tune: [T("copies", "Effects copied", 1, 1, 4, 1), T("spin", "Spindle spin-up (ms)", 360, 200, 700, 10), T("run", "Each thread run (ms)", 320, 180, 600, 10)],
  beats: [
    { name: "The spindle", note: "a spindle spins over Hina; her aura winds into it", run: async (C) => { tlResetAll(); const a = TL(), h = tlHead(a), S = tv(C, "spin"), n = tv(C, "copies"), life = S + n * tv(C, "run") + 700; C.sp = { x: h.x, y: h.y - 40 * a.s };
      sfx("Magic2", .22); sfx("SE_KEYA", .2);
      addP("hit", { x: C.sp.x, y: C.sp.y, life, draw: (c, p, u) => { const ms = u * life, al = Math.min(1, ms / 160) * Math.min(1, (life - ms) / 240), r = ms / 40, s = a.s, w = 12 * s * Math.abs(Math.cos(r));
        c.save(); c.globalAlpha = al; c.strokeStyle = "rgba(150,100,60,1)"; c.lineWidth = 3 * s; c.beginPath(); c.moveTo(p.x, p.y - 26 * s); c.lineTo(p.x, p.y + 22 * s); c.stroke();
        c.fillStyle = `rgba(${TL_ROSE},1)`; c.beginPath(); c.ellipse(p.x, p.y, Math.max(3, w + 6 * s), 10 * s, 0, 0, 7); c.fill(); c.strokeStyle = `rgba(255,200,215,1)`; c.lineWidth = 1.2; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(p.x - (w + 6 * s), p.y + i * 3.2 * s); c.lineTo(p.x + (w + 6 * s), p.y + i * 3.2 * s); c.stroke(); }
        c.fillStyle = "rgba(150,100,60,1)"; c.beginPath(); c.ellipse(p.x, p.y + 20 * s, 9 * s, 3 * s, 0, 0, 7); c.fill(); c.restore(); c.globalAlpha = 1; } });
      for (let i = 0; i < n; i++) { const rgb = TL_AURAS[i]; addP("ground", { x: OX(a), y: OY(a), life: S + 300, draw: (c, p, u) => glow(c, p.x, p.y - hgt(a) * .5, wid(a) * (1.1 - u * .5), rgb, .35 * Math.sin(u * Math.PI)) }); }
      for (let i = 0; i < 10; i++) { const an = rnd(0, 6.28), R = wid(a) * .7; homing("hit", { x: OX(a) + Math.cos(an) * R, y: OY(a) - hgt(a) * rnd(.2, .8) }, C.sp, TL_AURAS[0], { ms: S, arc: 30, r: 3 }); }
      await wait(S); } },
    { name: "Thread to the Model", gate: true, note: "per copy: a coloured thread runs along the link, wraps Zarg, he flashes that colour", run: async (C) => { const a = TL(), m = tlModel(), R = tv(C, "run"), n = tv(C, "copies"); markGate();
      for (let i = 0; i < n; i++) { const rgb = TL_AURAS[i], hex = "#" + rgb.split(",").map((v) => (+v).toString(16).padStart(2, "0")).join("");
        sfx("Twine", .28, 1.1 + i * .1); tlThread(C.sp, tlChest(m), { life: R + 400, grow: R * .7, rgb, sag: -50, w: 2.6 });
        await wait(R * .7); const P = tlChest(m), W = wid(m) * .6;
        addP("hit", { x: P.x, y: P.y, life: 520, draw: (c, p, u) => { const g = Math.min(1, u * 2.2), al = 1 - Math.max(0, u - .5) * 2; c.strokeStyle = `rgba(${rgb},${al})`; c.lineWidth = 4; c.beginPath(); c.ellipse(p.x, p.y, W, W * .28, 0, Math.PI * .5, Math.PI * .5 + g * Math.PI * 2); c.stroke(); } });
        sfx("BattleCursor_2", .25); flashActor(m, hex, 300).catch(() => {}); twinkles(P, { n: 4, r: 24 * m.s, rgb }); await wait(i < n - 1 ? 350 - R * .7 + R * .7 * .3 : 380); }
      await wait(200); } },
  ] });

// ───────── 8. Our Bond Is Unbreakable: the IP cover
def("tl_bondpay", { status: "approved", who: "hina", boss: "tlr", side: "ally", foes: 1, name: "Our Bond Is Unbreakable · IP cover", icon: "ic_bond", tag: "Cue · the Model uses an item · the Tailor pays up to SL + 1 of its IP",
  intro: "Just before Zarg's item goes off, a small gold spark runs along the thread from Hina to him, the coin-sized share of IP she pays.",
  rules: "Plays only when the Tailor actually pays some of the IP. The item's own animation follows (here a stand-in potion heal).",
  tune: [T("run", "Spark run (ms)", 360, 200, 700, 10)],
  beats: [
    { name: "The spark", gate: true, note: "a gold spark from Hina to Zarg along a faint thread", run: async (C) => { tlResetAll(); const a = TL(), m = tlModel(), R = tv(C, "run"), A = tlChest(a), B = tlChest(m); markGate();
      sfx("Coin", .3); tlThread(A, B, { life: R + 300, grow: 120, rgb: TL_ROSE, sag: -40, w: 1.4, rest: .2 });
      addP("hit", { x: A.x, y: A.y, life: R, draw: (c, p, u) => { const q = tlCurve(A, B, EASE.sine(u), -40); glow(c, q.x, q.y, 18, TL_GOLD, .9); glow(c, q.x, q.y, 6, "255,250,230", 1); } });
      await wait(R); sfx("BattleCursor_2", .22); tlGlint(B, { s: .5, ms: 320 }); await wait(160); } },
    ...tlSI("Zarg drinks a potion (the item's own animation)", async (C) => { const m = tlModel(); sfx("Heal3", .3); clip("041_heal_one_1", feet(m), { scale: m.s }); await wait(400); gameNum(m, 50, { kind: "heal" }); await wait(500); }),
  ] });
