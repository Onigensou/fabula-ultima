// ═════════ Merchant (Natural Fantasy Atlas) — trade. Loads after head.js. HOST-NEUTRAL (move-engine).
// Most Merchant skills are out of battle (Trade Points, rests, shops): their feedback is the Merchant page and toasts.
// In battle three things need a look: Expiration Date (a healing potion turns to poison), Power Nap (a nap mid-fight),
// Private Stock (Zarg pays an ally's IP with a Trade Point). No text: the nap's "sleep" is bubbles, never letters.
// the game's take (variant JSON): { n: targets, dish: 0|1, wake: 0|1 }
const MER = () => WA();
const meFoe = (i = 0) => (NF_PAGE ? foeList()[i] : moveTarget(i)) || foeList()[0];
const ME_GREEN = "140,236,140", ME_SOUR = "170,90,220", ME_GOLD = "255,214,90";
// a potion bottle (or a covered dish) flying on an arc
const meBottle = (from, to, ms, dish) => fly(from, to, { ms, arc: 90, spin: .22, ease: EASE.sine, draw: (c) => {
  if (dish) { c.fillStyle = "#e9e2d0"; c.beginPath(); c.ellipse(0, 3, 11, 3.5, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = "#c9ccd4"; c.beginPath(); c.arc(0, 2, 8, Math.PI, 0); c.fill(); return; }
  c.fillStyle = `rgba(${ME_GREEN},.95)`; c.beginPath(); c.arc(0, 3, 6, 0, Math.PI * 2); c.fill(); c.fillStyle = "#d8e8f0"; c.fillRect(-2, -7, 4, 6); c.fillStyle = "#8a5a3a"; c.fillRect(-2.5, -9, 5, 2.5); } });

// ───────── Expiration Date: a potion / delicacy that would heal deals poison instead
def("me_expire", { status: "approved", who: "zarg", boss: "mer", foes: 2, name: "Expiration Date", icon: "ic_expiration-date", tag: "A healing potion or delicacy Zarg made · poison damage instead (halved on 2+ targets)",
  intro: "Zarg tosses the potion (or serves the dish). It lands with the usual green healing sparkle, then the sparkle curdles: the green sours to purple, bubbles boil up and the poison clip plays. The hit reads as poison.",
  rules: "The ◆ beat is the poison damage (half your level + SL × 10, halved on 2+ targets: the game's number). The green-to-purple turn is what tells it apart from a normal potion.",
  tune: [TO("n", "Targets", ["1", "2"], 0), TO("dish", "Item", ["Potion", "Delicacy (Gourmet)"], 0), T("toss", "Toss (ms)", 420, 200, 800, 10), T("sour", "Sparkle sours (ms)", 380, 150, 800, 10), T("hold", "Hold after (ms)", 480, 100, 1000, 20)],
  beats: [
    { name: "Toss", note: "Zarg tosses the potion (or serves the dish)", run: async (C) => { const a = MER(), n = 1 + nfG(C, "n"), dish = nfG(C, "dish") === 1;
      sfx("SE_manto", .3); await lean(a, -8 * a.baseFlip, 160); lean(a, 0, 160).catch(() => {});
      await Promise.all(Array.from({ length: n }, (_, i) => (async () => { await wait(i * 90); await meBottle(nfHand(a), nfMid(meFoe(i)), tv(C, "toss"), dish); })())); } },
    { name: "Curdle", gate: true, note: "the green sparkle sours to purple; bubbles; poison", run: async (C) => { const n = 1 + nfG(C, "n"), S = tv(C, "sour");
      sfx("Break", .25); for (let i = 0; i < n; i++) { const t = meFoe(i), m = nfMid(t);
        addP("hit", { x: m.x, y: m.y, life: S + 400, draw: (c, p, u) => { const k = Math.min(1, u * (S + 400) / S), col = k < .5 ? ME_GREEN : ME_SOUR; glow(c, p.x, p.y, wid(t) * .7 * (1 + u * .3), col, .6 * (1 - Math.max(0, u - .7) / .3)); } });
        twinkles(m, { n: 8, r: 40 * t.s, rgb: ME_GREEN }); }
      sfx("Heal1", .2); await wait(S * .5); markGate(); sfx("Condition_Poison", .35);
      for (let i = 0; i < n; i++) { const t = meFoe(i), f = feet(t); clip("059_poison", f, { scale: t.s * .9 }); flashActor(t, "#c060ec", 380).catch(() => {}); hitReact(t, "normal");
        for (let k = 0; k < 10; k++) addP("hit", { x: OX(t) + rnd(-.3, .3) * wid(t), y: OY(t) - hgt(t) * rnd(.1, .5), vy: -rnd(.6, 1.4), life: rnd(400, 700), draw: (c, p, u) => { c.strokeStyle = `rgba(${ME_SOUR},${1 - u})`; c.lineWidth = 2; c.beginPath(); c.arc(p.x, p.y, 3 + u * 5, 0, Math.PI * 2); c.stroke(); } });
        if (NF_PAGE) gameNum(t, n > 1 ? 12 : 25, { element: "poison" }); }
      await wait(S * .5 + tv(C, "hold")); } },
  ] });

// ───────── Power Nap (Heroic): heal + cleanse, the turn ends, a nap until the next turn / HP loss / a hit
def("me_nap", { changes: [{"id":"r2-zzz","re":"go for a zzz kind of nap, and then healing","text":"Reordered: he plops down and snores first (big Z's float up from his head, the blue veil settles), then the heal, MP and cure beats roll over him while he sleeps. New sliders: Snore before the heal, Z every (ms). The bubbles are gone."}], who: "zarg", boss: "mer", foes: 1, name: "Power Nap (Heroic)", icon: "ic_skillful-dosage", tag: "Action · recover 20 + half level HP and MP, every status heals · then Napping",
  intro: "Zarg plops down right there on the battlefield and curls up. He snores: big soft Z's float up from his head and a blue veil settles on him. Mid-snore, the heal, MP and cure beats roll over him while he sleeps. With \"Woken by a hit\", a foe's attack lands and he jolts awake: the Z's pop and the veil snaps off.",
  rules: "The ◆ beat is the recovery, after the snore starts. The Z's + veil are the Napping status look while it lasts (the game's status icon too); it ends at the start of his turn, on HP loss, or when an attack or offensive spell hits him.",
  tune: [TO("wake", "Ends by", ["His next turn (fades)", "Woken by a hit (stand-in)"], 1), T("sit", "Sit down (ms)", 420, 200, 900, 10), T("snore", "Snore before the heal (ms)", 900, 300, 2000, 20), T("nap", "Nap loop after the heal (ms)", 1000, 400, 3000, 20), T("zgap", "Z every (ms)", 420, 200, 900, 10), T("hold", "Hold after (ms)", 420, 100, 1000, 20)],
  beats: [
    { name: "Sit", note: "he plops down and curls up", run: async (C) => { const a = MER(); sfx("Fall", .25); await squash(a, 1.18, .78, tv(C, "sit") * .5); await lean(a, 12 * a.baseFlip, tv(C, "sit") * .5); } },
    { name: "Snore", note: "big soft Z's float up; a blue veil settles", run: async (C) => { const a = MER(), m = center(a), h = nfHead(a), life = tv(C, "snore") + tv(C, "nap") + 2600;
      C.veil = { on: 1 };
      addP("field", { x: m.x, y: m.y, life, draw: (c, p, u) => { const al = C.veil.on * Math.min(1, u * life / 300); glow(c, p.x, p.y, wid(a) * 1.1, "120,150,230", .5 * al); } });
      const zed = (k) => addP("hit", { x: h.x + face(a) * 8, y: h.y - 4, life: 1500, k, draw: (c, p, u) => { const al = Math.min(1, u * 6) * (1 - u) * C.veil.on; if (al <= 0) return;
        const sz = (11 + u * 13) * a.s * (k % 2 ? .8 : 1), x = p.x + face(a) * u * 34 * a.s + Math.sin(u * 6 + k) * 5 * a.s, y = p.y - u * 62 * a.s;
        c.save(); c.translate(x, y); c.rotate(-.18 * face(a)); c.lineJoin = "round"; c.lineCap = "round";
        c.strokeStyle = `rgba(40,50,110,${al * .8})`; c.lineWidth = 7 * a.s; c.beginPath(); c.moveTo(-sz, -sz); c.lineTo(sz, -sz); c.lineTo(-sz, sz); c.lineTo(sz, sz); c.stroke();
        c.strokeStyle = `rgba(225,235,255,${al})`; c.lineWidth = 3.6 * a.s; c.beginPath(); c.moveTo(-sz, -sz); c.lineTo(sz, -sz); c.lineTo(-sz, sz); c.lineTo(sz, sz); c.stroke(); c.restore(); } });
      C.zOn = true; (async () => { let k = 0; while (C.zOn && C.veil.on) { zed(k++); await wait(tv(C, "zgap")); } })().catch(() => {});
      sfx("Sleep", .35); const N = tv(C, "snore"); for (let i = 0; i < Math.max(1, Math.round(N / 700)); i++) { await squash(a, 1.05, .95, 340); await squash(a, 1, 1, 340); } } },
    { name: "Recover", gate: true, note: "heal, MP and cure roll over him while he sleeps", run: async (C) => { const a = MER(); markGate(); nfHeal(a, "hp", 36); await wait(160); nfHeal(a, "mp", 36); await wait(160); nfHeal(a, "cure"); await wait(320);
      const N = tv(C, "nap"); for (let i = 0; i < Math.max(1, Math.round(N / 700)); i++) { await squash(a, 1.05, .95, 340); await squash(a, 1, 1, 340); }
      if (nfG(C, "wake") !== 1) { C.zOn = false; await tween(500, EASE.lin, (u) => { C.veil.on = 1 - u; }); lean(a, 0, 260).catch(() => {}); await squash(a, 1, 1, 260); } } },
    ...nfSI("a foe's attack hits him (its own animation)", async (C) => { if (nfG(C, "wake") !== 1) return; const t = meFoe(), a = MER(); await stepIn(t, a, 380, "DashA"); sfx("wslash", .45); clip("006_slash_physical", center(a), { scale: a.s }); hitReact(a, "normal"); gameNum(a, 22); }),
    { name: "Wake (if hit)", note: "he jolts awake; the Z's pop; the veil snaps off", run: async (C) => { const a = MER(); if (nfG(C, "wake") !== 1) { await wait(tv(C, "hold")); return; }
      C.zOn = false; C.veil.on = 0; sfx("Up1", .35); flashActor(a, "#ffffff", 200).catch(() => {}); sparks(nfHead(a), 8, "210,230,255", .7); await squash(a, .88, 1.14, 120); lean(a, 0, 160).catch(() => {}); await squash(a, 1, 1, 200);
      if (NF_PAGE) backHome(meFoe(), { quiet: true }).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ───────── Private Stock: Zarg pays an ally's IP with 1 Trade Point
def("me_stock", { status: "approved", who: "zarg", boss: "mer", side: "ally", foes: 1, name: "Private Stock", icon: "ic_private-stock", tag: "A PC spends SL + 2 IP or fewer · Zarg pays 1 Trade Point instead",
  intro: "Plays as the ally reaches for their potion (their own Inventory animation follows). Zarg flips a gold coin over to them with a grin; it lands in their satchel with a sparkle and a soft ding, and their IP pips stay full on the HUD.",
  rules: "The ◆ beat is the TP spend (the IP cost is ignored there). About 0.9 s, before the item's own animation.",
  tune: [T("flip", "Coin flight (ms)", 520, 250, 900, 10), T("hold", "Hold after (ms)", 360, 100, 900, 20)],
  beats: [
    { name: "Flip", note: "Zarg flips a gold coin to the ally", run: async (C) => { const a = MER(), t = moveTarget(0) || nfAllies()[0]; sfx("Coin", .4); await lean(a, -6 * a.baseFlip, 140); lean(a, 0, 160).catch(() => {});
      await fly(nfHand(a), { x: OX(t) - face(t) * wid(t) * .2, y: OY(t) - hgt(t) * .45 }, { ms: tv(C, "flip"), arc: 110, spin: .5, ease: EASE.sine, draw: (c, p) => { const w = 6 * Math.abs(Math.cos(p.t / 60)) + 1; glow(c, 0, 0, 14, ME_GOLD, .7); c.fillStyle = `rgb(${ME_GOLD})`; c.beginPath(); c.ellipse(0, 0, w, 7, 0, 0, Math.PI * 2); c.fill(); } }); } },
    { name: "Paid", gate: true, note: "it lands in their satchel; sparkle and a soft ding", run: async (C) => { const t = moveTarget(0) || nfAllies()[0], pt = { x: OX(t) - face(t) * wid(t) * .2, y: OY(t) - hgt(t) * .45 };
      markGate(); sfx("Bell3", .3); bbFx("gm_glint", pt, t, .4); twinkles(pt, { n: 8, r: 26 * t.s, rgb: ME_GOLD }); await wait(tv(C, "hold")); } },
    ...nfSI("the ally's potion (the game's own Inventory animation)", async (C) => { const t = moveTarget(0) || nfAllies()[0]; await wait(120); nfHeal(t, "hp", 40); await wait(300); }),
  ] });
