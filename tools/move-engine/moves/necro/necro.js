// ═════════ Necromancer (Fabula Ultima Bonus 01). Loads after head.js. HOST-NEUTRAL (move-engine).
// Six moments: the raise (Birth of the Cruel), the death save (Beyond the Realms of Death), a Grave Point gained,
// Rondo of Nightmare's dark wave, For Whom the Bell Tolls, and Pulse of the Maggots switching on / off.
// Palette: grave green (the Grave Point pip colour #8fb53a) + violet souls. No text, no cut-ins.
const NC_GRAVE = "143,181,58", NC_PALE = "214,240,170", NC_SOUL = "185,120,255", NC_DEEP = "30,12,40", NC_ROT = "110,150,70";
const NC = () => WA();                                   // the Necromancer
const ncFoe = (i = 0) => (TF_PAGE ? [ACT.orc, ACT.orcB, ACT.orcC][i] : moveTarget(i)) || ORC;
const ncSI = (name, run) => (TF_PAGE ? [{ name: "Stand-in · " + name, note: "not part of the animation", run }] : []);
const ncChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const ncHead = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .92 });
// page-only: put an actor back the way the stage started it (the raise and the death save change looks)
function ncReset(a) { if (!a) return; a.el.style.opacity = 1; a.media.style.filter = ""; a.rot = 0; a.kx = 1; a.ky = 1; a.lift = 0; setPos(a, a.dx, a.dy); }
// a soul wisp: a green-cored violet mote on a curved path
function ncWisp(from, to, { ms = 620, arc = 90, s = 1 } = {}) {
  homing("hit", from, to, NC_SOUL, { ms, arc, r: 5 * s });
  addP("hit", { x: from.x, y: from.y, life: ms, draw: (c, p, u) => { const e = EASE.sine(u), x = lerp(from.x, to.x, e), y = lerp(from.y, to.y, e) - Math.sin(u * Math.PI) * arc * .6;
    glow(c, x, y, 26 * s, NC_SOUL, .55); glow(c, x, y, 9 * s, NC_PALE, .95); } });
  return wait(ms);
}
// the Grave Point pip catching a wisp: a small green pop over the head
function ncPip(a, { up = true } = {}) { const h = ncHead(a); h.y -= 26 * a.s;
  addP("hit", { x: h.x, y: h.y, life: 520, draw: (c, p, u) => { const s = Math.sin(u * Math.PI); glow(c, p.x, p.y, 30 * s * a.s, NC_GRAVE, up ? .9 : .6); glow(c, p.x, p.y, 9 * s * a.s, NC_PALE, 1); } });
  twinkles(h, { n: up ? 5 : 3, r: 22 * a.s, rgb: NC_GRAVE }); }
// grave runes: a slowly turning ring of ticks on the ground under a body
function ncRunes(a, ms, { r = 1, rgb = NC_GRAVE } = {}) { const f = feet(a), R = wid(a) * .85 * r;
  addP("ground", { x: f.x, y: f.y, life: ms, draw: (c, p, u) => { const al = Math.min(1, u * 6) * Math.min(1, (1 - u) * 5), rot = u * 1.4;
    c.strokeStyle = `rgba(${rgb},${.8 * al})`; c.lineWidth = 3; c.beginPath(); c.ellipse(p.x, p.y, R, R * .3, 0, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = `rgba(${NC_SOUL},${.6 * al})`; c.lineWidth = 2; c.beginPath(); c.ellipse(p.x, p.y, R * .72, R * .22, 0, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 12; i++) { const an = rot + i * Math.PI / 6, x = p.x + Math.cos(an) * R * .86, y = p.y + Math.sin(an) * R * .26;
      c.fillStyle = `rgba(${NC_PALE},${.9 * al})`; c.fillRect(x - 2, y - 5, 4, 10); }
    glow(c, p.x, p.y, R * .9, rgb, .25 * al); } });
}
// the game: the Necromancer's own KO art (sheet prop sprite_ko, cfg.casterPoses { ko }) when wired; the page has none (fallback)
const ncHasKo = (a) => !TF_PAGE && !!(typeof TL !== "undefined" && TL.POSE && TL.POSE[a.key] && TL.POSE[a.key].ko && TL.POSE[a.key].ko.img);
const NC_UNDEAD = "sepia(.5) hue-rotate(50deg) saturate(.7) brightness(.82) contrast(1.1)";

// ───────── 1. Birth of the Cruel: the raise
def("nc_raise", { status: "approved", who: "keren", boss: "nec", foes: 1,
  changes: [{ id: "r2-sfx", re: "remove Devil1 and Monster3 sfx", text: "Both removed. The price beat ends on the absorb sound, and the rise plays Raise2 + the small shake only." }], name: "Birth of the Cruel · the raise", icon: "ic_cruel", tag: "Heroic · a non-Villain NPC dies · spend 2 Grave Points",
  intro: "The foe falls. Green grave runes open under the body, two soul wisps (the 2 Grave Points) leave Keren and sink into it, and a thin violet thread ties her to the corpse while her own glow dims (the max HP and MP toll). The body jerks upright in two stiff steps, takes an undead tint, its eyes flare green, and it turns to face its old allies.",
  rules: "The ◆ beat is where the game swaps in the Minion. In the game the clone keeps the undead tint as its look for as long as it lasts.",
  tune: [T("runes", "Runes open (ms)", 520, 200, 1000, 20), T("wisp", "Wisp flight (ms)", 560, 300, 1000, 20), T("rise", "Each rise step (ms)", 260, 120, 600, 20), T("hold", "Hold at the end (ms)", 600, 200, 1400, 20)],
  beats: [
    ...ncSI("the killing blow (any attack)", async (C) => { const t = ncFoe(); ncReset(t); sfx("wslash", .45); clip("006_slash_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 34); await wait(300);
      sfx("Collapse2", .4); lean(t, -82 * (t.baseFlip || 1), 420, EASE.inCubic).catch(() => {}); await fadeActor(t, .55, 420); }),
    { name: "Grave runes", note: "runes open under the body; the corpse darkens", run: async (C) => { const t = ncFoe(), L = tv(C, "runes"); sfx("Darkness2", .35); ncRunes(t, L + tv(C, "wisp") + 3 * tv(C, "rise") + 900); t.media.style.filter = "brightness(.55)"; await wait(L); } },
    { name: "The price", note: "two wisps leave Keren for the body; a violet thread holds; her glow dims (the toll)", run: async (C) => { const a = NC(), t = ncFoe(), ms = tv(C, "wisp");
      sfx("Absorb1", .3); ncPip(a, { up: false }); ncWisp(ncHead(a), ncChest(t), { ms, s: a.s }); await wait(120); ncWisp(ncHead(a), ncChest(t), { ms, s: a.s, arc: 130 });
      const A = ncChest(a), B = ncChest(t), Tot = ms + 3 * tv(C, "rise") + 600;
      addP("hit", { x: A.x, y: A.y, life: Tot, draw: (c, p, u) => { const al = Math.min(1, u * 5) * (1 - u); c.strokeStyle = `rgba(${NC_SOUL},${.7 * al})`; c.lineWidth = 2; c.beginPath(); c.moveTo(A.x, A.y);
        for (let i = 1; i <= 20; i++) { const v = i / 20; c.lineTo(lerp(A.x, B.x, v), lerp(A.y, B.y, v) - Math.sin(v * Math.PI) * 40 + Math.sin(v * 14 + u * 30) * 3); } c.stroke(); } });
      flashActor(a, "#7a3fb0", 400).catch(() => {}); await wait(ms); } },
    { name: "It rises", gate: true, note: "two stiff jerks upright, undead tint, green eyes, it turns to face the foes", run: async (C) => { const t = ncFoe(), r = tv(C, "rise"); markGate();
      sfx("Raise2", .4); await lean(t, -40 * (t.baseFlip || 1), r, EASE.out); await wait(90); shake(4, 140); await lean(t, 0, r, EASE.outBack || EASE.out);
      t.media.style.filter = NC_UNDEAD; fadeActor(t, 1, 200).catch(() => {}); flashActor(t, "#8fb53a", 380).catch(() => {});
      const h = bbFx("dark_eruption", feet(t), t, .8, { rate: 1.6 }); tfStopAfter(h, 700, 220);
      const e = { x: OX(t) + face(t) * wid(t) * .1, y: OY(t) - hgt(t) * .82 }; for (let i = 0; i < 2; i++) addP("hit", { x: e.x + (i ? 9 : -9) * t.s, y: e.y, life: 900, draw: (c, p, u) => glow(c, p.x, p.y, 14 * t.s * (1 - u * .5), NC_GRAVE, 1 - u) });
      await wait(r); await squash(t, -1, 1, 220); sfx("Up4", .25); await wait(tv(C, "hold")); if (TF_PAGE) { await wait(400); ncReset(t); } } },
  ] });

// ───────── 2. Beyond the Realms of Death: the death save
def("nc_save", { status: "approved", who: "keren", boss: "nec", foes: 1,
  changes: [{ id: "r2-ko", re: "use default actor KO sprite if that is wired in, otherwise do this", text: "Noted for the game port: the Necromancer drops into the sheet's sprite_ko (same as Beyond Death and Symbol of Rebirth) and stands back up on the rise; an actor with no KO art gets this lean-and-fade. The page has no KO art for Keren, so it still shows the fallback." }], name: "Beyond the Realms of Death · the death save", icon: "ic_Shadowed_Vigil", tag: "First time at 0 HP in a battle · lose all Grave Points, heal SL × that many",
  intro: "The killing hit lands and Keren drops (in the game: her own KO sprite, like Beyond Death and Symbol of Rebirth; here a fall-back lean and fade). The world dims, one low heartbeat, and every Grave Point leaves the pip over her head and pours back into her body. She stands up in a burst of grave-green light and the heal number lands.",
  rules: "Wisps = the Grave Points spent (1 to 6). The ◆ beat is the heal (SL × Grave Points). One heartbeat, no cut-in.",
  tune: [T("gp", "Grave Points spent", 3, 1, 6, 1), T("sl", "Beyond the Realms SL", 3, 1, 5, 1), T("down", "Lies down (ms)", 520, 200, 1000, 20), T("pour", "Wisps pour back (ms)", 640, 300, 1200, 20)],
  beats: [
    ...ncSI("the foe's killing hit", async (C) => { const a = NC(); ncReset(a); sfx("SE_BTL_HitBlowM", .45); clip("001_hit_physical", center(a), { scale: a.s }); hitReact(a, "heavy"); gameNum(a, 41); await wait(260); }),
    { name: "Down", note: "Keren falls (game: her KO sprite)", run: async (C) => { const a = NC(); sfx("SE_DOWNC", .45); C.ko = ncHasKo(a);
      if (C.ko) { a.pose = "ko"; dustBurst(feet(a), { n: 8, s: a.s * .7 }); } else { lean(a, 78 * (a.baseFlip || 1), 360, EASE.inCubic).catch(() => {}); liftTo(a, -8, 360).catch(() => {}); await fadeActor(a, .7, 360); }
      fdim(.62, 500, "#0a0410").catch(() => {}); vignette(.9, 600).catch(() => {}); await wait(tv(C, "down")); } },
    { name: "The vigil", note: "one heartbeat; the pip empties, every Grave Point swirls back into her", run: async (C) => { const a = NC(), n = tv(C, "gp"), ms = tv(C, "pour"), h = ncHead(a); h.y -= 26 * a.s;
      sfx("Down2", .4); shake(3, 160); addP("hit", { x: OX(a), y: OY(a), life: 600, draw: (c, p, u) => glow(c, p.x, p.y - hgt(a) * .3, 140 * a.s * (1 + u * .4), "150,30,60", .4 * (1 - u)) });
      for (let i = 0; i < n; i++) { const an = (i / n) * Math.PI * 2; ncWisp({ x: h.x + Math.cos(an) * 60 * a.s, y: h.y + Math.sin(an) * 24 * a.s }, ncChest(a), { ms: ms - i * 40, arc: 70, s: a.s }); await wait(60); }
      sfx("Absorb1", .32); await wait(ms - 60 * Math.min(n, 3)); } },
    { name: "Rise", gate: true, note: "she stands in a burst of grave-green light; the heal lands", run: async (C) => { const a = NC(); markGate(); if (C.ko) a.pose = null; sfx("Raise1", .45); sfx("Flash2", .25);
      fdim(0, 380).catch(() => {}); vignette(0, 500).catch(() => {}); liftTo(a, 0, 260).catch(() => {}); lean(a, 0, 260, EASE.out).catch(() => {}); fadeActor(a, 1, 200).catch(() => {});
      flashActor(a, "#c9ff8a", 420).catch(() => {}); ring(feet(a), { rgb: NC_GRAVE, r0: 20, r1: 260, ms: 620, w: 6, s: a.s }); twinkles(ncChest(a), { n: 12, r: 60 * a.s, rgb: NC_GRAVE });
      const h = bbFx("dark_aura", feet(a), a, 1.2, { rate: 1.4 }); tfStopAfter(h, 600, 220);
      if (TF_PAGE) gameNum(a, tv(C, "sl") * tv(C, "gp"), { kind: "heal" }); await wait(800); } },
  ] });

// ───────── 3. A Grave Point gained (Beyond the Realms / Fear Is the Key)
def("nc_gain", { status: "approved", who: "keren", boss: "nec", foes: 1, name: "Grave Point gained", icon: "ic_delirium", tag: "A creature in Crisis loses HP · or Fear Is the Key",
  intro: "A small wisp tears out of the creature in Crisis and flies to Keren; the pip over her head pops green. Fear Is the Key adds a soft green glint on her for the HP and MP she recovers.",
  rules: "Kept short on purpose: it can play several times a round. Who dealt the damage doesn't matter; the wisp always comes from the creature that lost HP.",
  tune: [TO("src", "Why", ["Beyond the Realms (a creature in Crisis)", "Fear Is the Key (+ HP and MP)"], 0), T("fly", "Wisp flight (ms)", 460, 250, 900, 10)],
  beats: [
    ...ncSI("an ally's hit on a foe in Crisis", async (C) => { const t = ncFoe(); ncReset(t); sfx("wslash", .45); clip("006_slash_physical", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 16); await wait(200); }),
    { name: "The wisp", gate: true, note: "out of the creature, into Keren; the pip pops", run: async (C) => { const a = NC(), t = ncFoe(); markGate(); sfx("Magic2", .22); twinkles(ncChest(t), { n: 4, r: 20 * t.s, rgb: NC_SOUL });
      await ncWisp(ncChest(t), ncHead(a), { ms: tv(C, "fly"), s: a.s }); sfx("BattleCursor_2", .3); ncPip(a);
      if (tv(C, "src") === 1) { sfx("Heal3", .22); flashActor(a, "#b8f080", 300).catch(() => {}); if (TF_PAGE) { gameNum(a, 6, { kind: "heal" }); gameNum(a, 6, { kind: "heal", resource: "mp" }); } }
      await wait(380); } },
  ] });

// ───────── 4. Rondo of Nightmare: the spread
def("nc_rondo", { status: "approved", who: "keren", boss: "nec", foes: 3, name: "Rondo of Nightmare", icon: "ic_Impalement", tag: "Single-target offensive spell · spend 2 Grave Points · hits every creature you can see, as dark",
  intro: "The spell's own cast and hit play first (the game's animation). Then the hit point blooms into a black ring that rolls out across the field; each creature it passes flashes dark as the same spell lands on it, nearest first, allies too.",
  rules: "The ◆ beat starts the wave; each creature's number lands as the ring reaches it. The Necromancer is never hit.",
  tune: [T("speed", "Ring speed (px/s)", 900, 400, 1800, 50), T("hold", "Hold after (ms)", 500, 200, 1200, 20)],
  beats: [
    ...ncSI("the spell's own cast and hit (here a dark bolt)", async (C) => { [ACT.orc, ACT.orcB, ACT.orcC, ACT.hina, ACT.zarg, ACT.blanche].forEach(ncReset); const a = NC(), t = ncFoe(); sfx("Darkness1", .3);
      await ncWisp(ncChest(a), center(t), { ms: 420, s: a.s }); clip("101_darkness_one_1", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 22, { element: "dark" }); await wait(260); }),
    { name: "Nightmare wave", gate: true, note: "a black ring from the first target; everyone it passes takes the spell as dark", run: async (C) => { const a = NC(), o = ncFoe(), c0 = feet(o), sp = tv(C, "speed") / 1000;
      markGate(); sfx("Darkness5", .4); sfx("Bell1", .18); shake(5, 260); const h = bbFx("dark_implosion", center(o), o, .9, { rate: 1.5 }); tfStopAfter(h, 600, 200);
      const all = (TF_PAGE ? [ACT.orcB, ACT.orcC, ACT.hina, ACT.zarg, ACT.blanche] : TARGETS.slice(1)).filter((x) => x && x !== a);
      const far = Math.max(300, ...all.map((x) => Math.hypot(OX(x) - c0.x, OY(x) - c0.y))), Tot = far / sp + 300;
      addP("ground", { x: c0.x, y: c0.y, life: Tot, draw: (c, p, u) => { const r = u * Tot * sp, al = 1 - u * .7; c.strokeStyle = `rgba(${NC_SOUL},${.75 * al})`; c.lineWidth = 10; c.beginPath(); c.ellipse(p.x, p.y, r, r * .32, 0, 0, Math.PI * 2); c.stroke();
        c.strokeStyle = `rgba(${NC_DEEP},${.85 * al})`; c.lineWidth = 22; c.beginPath(); c.ellipse(p.x, p.y, Math.max(0, r - 16), Math.max(0, r - 16) * .32, 0, 0, Math.PI * 2); c.stroke(); } });
      fdim(.25, 300, "#12051c").catch(() => {});
      await Promise.all(all.map(async (x) => { await wait(Math.hypot(OX(x) - c0.x, OY(x) - c0.y) / sp); clip("101_darkness_one_1", center(x), { scale: x.s * .9 }); flashActor(x, "#5a2a8a", 260).catch(() => {}); hitReact(x, "light"); sfx("Darkness4", .14); if (TF_PAGE) gameNum(x, 22, { element: "dark" }); }));
      fdim(0, 400).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ───────── 5. For Whom the Bell Tolls
def("nc_bell", { status: "approved", who: "keren", boss: "nec", foes: 1, name: "For Whom the Bell Tolls", icon: "ic_blackblood", tag: "Your spell hits one creature · spend 1 Grave Point · extra damage, or Shaken",
  intro: "As the spell lands, a spectral bell hangs over the target, swings once and tolls (Bell1, the game's ominous bell). A dark ring drops over the target. With statuses on it, the toll cracks into extra dark damage; with none, it shivers into Shaken.",
  rules: "Extra damage = (SL × 2) + the number of statuses on the target. The ◆ beat is the toll.",
  tune: [TO("opt", "Option (set by the target's statuses)", ["Extra damage (target has statuses)", "Shaken (target has none)"], 0), T("swing", "Bell swing (ms)", 420, 200, 900, 20), T("hold", "Hold after (ms)", 420, 150, 1000, 20)],
  beats: [
    ...ncSI("the spell's own hit", async (C) => { const t = ncFoe(); ncReset(t); sfx("Darkness1", .3); clip("101_darkness_one_1", center(t), { scale: t.s }); hitReact(t, "normal"); gameNum(t, 20, { element: "dark" }); await wait(200); }),
    { name: "The bell", note: "a spectral bell fades in over the target and swings", run: async (C) => { const t = ncFoe(), B = { x: OX(t), y: OY(t) - hgt(t) * 1.25 }, S = tv(C, "swing"), Tot = S + 900, k = t.s;
      sfx("Magic1", .18);
      addP("hit", { x: B.x, y: B.y, life: Tot, draw: (c, p, u) => { const ms = u * Tot, al = Math.min(1, ms / 200) * Math.min(1, (Tot - ms) / 300), sw = Math.sin(Math.min(1, ms / S) * Math.PI * 2) * .35 * Math.max(0, 1 - ms / Tot);
        c.save(); c.translate(p.x, p.y - 30 * k); c.rotate(sw); c.globalAlpha = al; glow(c, 0, 40 * k, 60 * k, NC_SOUL, .45);
        c.fillStyle = `rgba(40,20,60,.85)`; c.strokeStyle = `rgba(${NC_PALE},.9)`; c.lineWidth = 2.5; c.beginPath(); c.moveTo(-8 * k, 0); c.quadraticCurveTo(-22 * k, 18 * k, -26 * k, 56 * k);
        c.lineTo(26 * k, 56 * k); c.quadraticCurveTo(22 * k, 18 * k, 8 * k, 0); c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.arc(0, 58 * k, 6 * k, 0, Math.PI * 2); c.fillStyle = `rgba(${NC_GRAVE},1)`; c.fill();
        c.restore(); c.globalAlpha = 1; } });
      await wait(S); } },
    { name: "The toll", gate: true, note: "it tolls: a dark ring drops; extra damage cracks, or a Shaken shiver", run: async (C) => { const t = ncFoe(); markGate(); sfx("Bell1", .4); shake(4, 200);
      ring(feet(t), { rgb: NC_SOUL, r0: wid(t) * .9, r1: wid(t) * .3, ms: 380, w: 7, s: 1 }); ring({ x: OX(t), y: OY(t) - hgt(t) * 1.2 }, { rgb: NC_PALE, r0: 10, r1: 120, ms: 520, w: 3, s: t.s, layer: "hit" });
      if (tv(C, "opt") === 0) { await wait(160); sfx("Darkness4", .3); const h = bbFx("dark_implosion", center(t), t, .7, { rate: 1.8 }); tfStopAfter(h, 520, 160); hitReact(t, "normal"); flashActor(t, "#6a2aa0", 260).catch(() => {}); if (TF_PAGE) gameNum(t, 9, { element: "dark" }); }
      else { await wait(160); statusBeat(t); sfx("down1", .3); flashActor(t, "#8fb4ff", 420).catch(() => {}); await bbShiver(t, 480); }
      await wait(tv(C, "hold")); } },
  ] });

// ───────── 6. Pulse of the Maggots: on / off
def("nc_pulse", { status: "approved", who: "keren", boss: "nec", foes: 0, name: "Pulse of the Maggots", icon: "ic_carve_and_spit", tag: "Heroic · while you have 1+ Grave Point: IM dark + poison, RS physical, VU light",
  intro: "On (the first Grave Point): sickly green motes writhe up Keren from the ground, a poison bubble pops at her feet and a slow dark aura closes round her as the affinities lock. Off (the last Grave Point spent): the motes sink back into the ground and the aura thins away.",
  rules: "Plays only when the state flips, not on every Grave Point. While it's on, the buff icon is the reminder (no lasting overlay).",
  tune: [TO("mode", "Switch", ["On (first Grave Point)", "Off (last Grave Point spent)"], 0), T("len", "Length (ms)", 820, 400, 1600, 20)],
  beats: [
    { name: "Pulse", gate: true, note: "motes writhe up and the aura closes (on), or sink and thin away (off)", run: async (C) => { const a = NC(), L = tv(C, "len"), on = tv(C, "mode") === 0, f = feet(a); markGate();
      if (on) { sfx("Poison", .3); sfx("Darkness2", .22); const h = bbFx("mu_hit_poison", f, a, .5, { rate: 1.2 }); tfStopAfter(h, 520, 160); const d = bbFx("dark_aura", f, a, 1.15, { rate: .9 }); tfStopAfter(d, L, 260); flashActor(a, "#8fb53a", 360).catch(() => {}); }
      else { sfx("down1", .22); flashActor(a, "#5a6a40", 300).catch(() => {}); }
      for (let i = 0; i < 26; i++) { const x0 = f.x + rnd(-wid(a) * .45, wid(a) * .45), ph = rnd(0, 6), sp = rnd(.6, 1.2), rgb = i % 3 ? NC_ROT : NC_SOUL;
        addP("hit", { x: x0, y: f.y, life: L * rnd(.7, 1), draw: (c, p, u) => { const v = on ? u : 1 - u, y = p.y - v * hgt(a) * 1.05 * sp, x = p.x + Math.sin(u * 9 + ph) * 9 * a.s, al = Math.sin(u * Math.PI);
          glow(c, x, y, 9 * a.s, rgb, .75 * al); c.fillStyle = `rgba(${NC_PALE},${.8 * al})`; c.fillRect(x - 1.5, y - 3, 3, 6); } }); }
      await wait(L); } },
  ] });

// ───────── 7. Children of the Grave: Speak with the Dead (r4)
// a pale copy of the undead lifts out of its body: afterimages read a.lift when they are made, so the lift is set for the copy and put back at once
function ncSpirit(t, h, { op = .42, ms = 260 } = {}) { const l0 = t.lift || 0; t.lift = l0 + h; afterimage(t, { opacity: op, ms, filter: "grayscale(1) brightness(1.9) sepia(.35) hue-rotate(60deg)" }); t.lift = l0; }
def("nc_speak", { status: "approved", who: "keren", boss: "nec", foes: 1, name: "Children of the Grave · Speak with the Dead", icon: "ic_Shadowed_Vigil", tag: "Once per scene · ask an undead one question · the GM answers in its voice",
  intro: "Keren reaches out: a pale green thread runs from her to the undead and grave runes turn under it. Its spirit lifts a little out of the body, a pale copy that hangs and listens. The question box opens on the ◆ beat. When the GM's answer is sent, the spirit sinks back and the runes fade.",
  rules: "Plays in battle only (the Speak with the Dead skill). Outside battle the Party Menu and token-HUD buttons open the question box with no animation. No words on the field: the question and answer stay in the box.",
  tune: [T("lift", "Spirit lift (px)", 46, 20, 100, 2), T("listen", "Listen hold (ms)", 900, 400, 2000, 20), T("sink", "Sink back (ms)", 520, 250, 1000, 20)],
  beats: [
    ...ncSI("an undead foe (the orc, tinted)", async (C) => { const t = ncFoe(); ncReset(t); t.media.style.filter = NC_UNDEAD; await wait(120); }),
    { name: "The calling", note: "a pale thread from Keren to the undead; runes turn under it", run: async (C) => { const a = NC(), t = ncFoe(); sfx("Magic2", .22);
      flashActor(a, "#b8f080", 280).catch(() => {}); twinkles(ncHead(a), { n: 4, r: 18 * a.s, rgb: NC_GRAVE });
      ncRunes(t, 900 + tv(C, "listen") + tv(C, "sink"), { r: .9 }); await ncWisp(ncHead(a), ncHead(t), { ms: 520, arc: 50, s: a.s * .8 }); } },
    { name: "The spirit listens", gate: true, note: "a pale copy lifts out of the body and hangs; the question box opens here", run: async (C) => { const t = ncFoe(), H = tv(C, "lift") * t.s, L = tv(C, "listen");
      markGate(); sfx("Absorb1", .25); sfx("Darkness2", .14); flashActor(t, "#d6f0aa", 300).catch(() => {});
      for (let i = 1; i <= 6; i++) { ncSpirit(t, H * i / 6, { op: .18 + i * .04, ms: 300 }); await wait(60); }
      const end = L; for (let ms = 0; ms < end; ms += 70) { ncSpirit(t, H + Math.sin(ms / 260) * 4 * t.s, { op: .32, ms: 240 }); if (ms % 420 === 0) twinkles(ncHead(t), { n: 2, r: 16 * t.s, rgb: NC_SOUL }); await wait(70); } } },
    { name: "Back to rest", note: "after the answer: the spirit sinks back into the body", run: async (C) => { const t = ncFoe(), H = tv(C, "lift") * t.s, S = tv(C, "sink"), n = Math.max(3, Math.round(S / 70));
      sfx("Magic1", .14); for (let i = n; i >= 0; i--) { ncSpirit(t, H * i / n, { op: .14 + .26 * i / n, ms: 240 }); await wait(S / n); }
      twinkles(ncChest(t), { n: 3, r: 14 * t.s, rgb: NC_GRAVE }); await wait(300); } },
  ] });
