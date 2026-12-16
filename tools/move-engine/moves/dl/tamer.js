// ═════════ Tamer (Dark Fantasy Atlas) — negotiation, the creature stock, fusion. Loads after head.js. HOST-NEUTRAL (move-engine).
// Keren casts. Our own device: the Tether Seal, a palm-sized ring of bone and brass on her belt that holds the stock as
// glowing motes. Every move opens with the same short beat (tmOpen: her hand drops to the belt, the seal clicks open and its
// four attitude quarters spread) so the class reads as one family. The stock "data" look = small square brass motes.
// Attitude colours: Eager amber, Angry crimson, Sneaky violet, Scared ice-blue. No floating text, no speech bubbles, no cut-ins.
// Round 2: Negotiate plays out on the field (walk up, camera on the target, the creature steps up) and the creature talks in
// the game's SYSTEM MESSAGE WINDOW (a UI panel, tmMsg below; the game drives its own window through TF_GAME.msg).
// Numbers / MISS are the game's own.
// Stand-in creatures on the page: the scaffold orc (creature A, the one Keren talks to), the Forge Beastiary Imp
// (Beastiary/Imp_Battle_Idle.webm, creature B) and Nox Hound (Beastiary/NoxHound_Battle_Idle.webm, the fused creature),
// copied to anim/img/tamer/. In the game the art comes from the Tamer Stock (TF_GAME.art, see the port notes).
const TM_BRASS = "214,170,90", TM_BONE = "240,230,205", TM_LIGHT = "255,222,150", TM_WHITE = "255,250,236", TM_GREY = "150,150,160";
const TM_ATT = [{ k: "eager", rgb: "255,178,64", hex: "#ffb240" }, { k: "angry", rgb: "232,56,72", hex: "#e83848" }, { k: "sneaky", rgb: "168,104,255", hex: "#a868ff" }, { k: "scared", rgb: "140,212,255", hex: "#8cd4ff" }];
const TM_ATT_OPTS = ["Eager (amber)", "Angry (crimson)", "Sneaky (violet)", "Scared (ice-blue)"];
const TM_EL = ["physical", "fire", "ice", "bolt", "earth", "air", "light", "dark", "poison"];
const TM_EL_RGB = { physical: "225,225,235", fire: "255,140,60", ice: "150,220,255", bolt: "255,236,120", earth: "214,170,110", air: "160,255,200", light: "255,240,170", dark: "150,90,255", poison: "190,110,255" };
const TM_EL_HIT = { physical: "006_slash_physical", fire: "003_hit_fire", ice: "004_hit_ice", bolt: "005_hit_thunder", earth: "086_earth_one_1", air: "091_wind_one_1", light: "097_light_one_2", dark: "101_darkness_one_1", poison: "059_poison" };
const TM = () => WA();                                                     // the Tamer
const tmFoe = (i = 0) => (TF_PAGE ? [ACT.orc, ACT.orcB, ACT.orcC][i] : moveTarget(i)) || ORC;
// the ally a creature shields (Interceptor): page Zarg; game the move's target
const tmAlly = () => (TF_PAGE ? ACT.zarg : moveTarget(0)) || WA();
// the foe whose hit is intercepted: page the orc; game TF_GAME.foes[0]
const tmAttacker = () => (TF_PAGE ? ACT.orc : (TF_GAME && TF_GAME.foes && TF_GAME.foes[0])) || ORC;
const tmAtt = (C) => TM_ATT[tv(C, "att") || 0] || TM_ATT[0];
const tmTPE = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
// creature art: { src, nat (+1 = the art faces right, -1 = faces left), hb (in-game box height before depth scale) }
// r2 facing fix: the scaffold orc art faces LEFT natively (the stage flips it to -1 so it faces the party); r1 said nat +1, so every
// phantom of it faced away from its target. Now read from the battler itself: nat = facing × flip.
const tmNat = (o) => (o ? face(o) * (o.baseFlip || o.flip || 1) : -1);
const tmArt = (k) => { const g = !TF_PAGE && TF_GAME && TF_GAME.art && TF_GAME.art[k]; if (g) return g;
  if (k === "b") return { src: M.sprites.tamer_imp, nat: -1, hb: 202 }; if (k === "fused") return { src: M.sprites.tamer_hound, nat: -1, hb: 202 };
  return { src: M.sprites.orc, nat: tmNat(ACT.orc), hb: (ACT.orc && ACT.orc.hb) || 202 }; };
// which way (screen x) one point lies from another: -1 left, +1 right
const tmDir = (fromX, toX, dflt = -1) => Math.sign(toX - fromX) || dflt;
// the creature's display name (page: the stand-in's; game: TF_GAME.name or the token's)
const tmName = (t) => (!TF_PAGE && TF_GAME && TF_GAME.name) || (t && t.name) || "Orc";
// the Tether Seal on the belt
const tmSealPt = (a) => ({ x: OX(a) + face(a) * wid(a) * .05, y: OY(a) - (a.lift || 0) - hgt(a) * .44 });
const tmChest = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .55 });
const tmHead = (a) => ({ x: OX(a), y: OY(a) - (a.lift || 0) - hgt(a) * .95 });
// page only: put an actor back the way the stage started it
function tmReset(...list) { if (!TF_PAGE) return; for (const a of list) { if (!a) continue; a.el.style.opacity = 1; a.media.style.filter = ""; a.rot = 0; a.kx = 1; a.ky = 1; a.lift = 0; if (a.baseFlip != null) a.flip = a.baseFlip; if (!a.tmHome) a.tmHome = { dx: a.dx, dy: a.dy }; setPos(a, a.tmHome.dx, a.tmHome.dy); } }

// ───────── shared drawing
// the seal itself: brass ring, bone ticks, and four attitude quarters that spread out (open) and close back
function tmSeal(a, ms, { open = 1, dim = false, k = 1 } = {}) { const s = a.s * k;
  addP("hit", { x: 0, y: 0, life: ms, draw: (c, p, u) => { const q = tmSealPt(a), al = Math.min(1, u * 6) * Math.min(1, (1 - u) * 4), sp = Math.sin(Math.min(1, u * 1.6) * Math.PI) * open, R = 9 * s;
    if (dim) { glow(c, q.x, q.y, 16 * s, TM_GREY, .5 * al); c.strokeStyle = `rgba(${TM_GREY},${.8 * al})`; c.lineWidth = 2; c.beginPath(); c.arc(q.x, q.y, R, 0, Math.PI * 2); c.stroke(); return; }
    glow(c, q.x, q.y, (22 + 26 * sp) * s, TM_LIGHT, .45 * al);
    c.strokeStyle = `rgba(${TM_BRASS},${al})`; c.lineWidth = 2.6 * s; c.beginPath(); c.arc(q.x, q.y, R, 0, Math.PI * 2); c.stroke();
    c.fillStyle = `rgba(${TM_BONE},${al})`; for (let i = 0; i < 8; i++) { const an = i * Math.PI / 4 + u * .8; c.fillRect(q.x + Math.cos(an) * R - 1.2 * s, q.y + Math.sin(an) * R - 1.2 * s, 2.4 * s, 2.4 * s); }
    for (let i = 0; i < 4; i++) { const an = -Math.PI / 4 + i * Math.PI / 2 + u * 1.4, d = R + 4 * s + 12 * s * sp; c.strokeStyle = `rgba(${TM_ATT[i].rgb},${.95 * al})`; c.lineWidth = 3 * s;
      c.beginPath(); c.arc(q.x + Math.cos(an) * (d - R), q.y + Math.sin(an) * (d - R), R + 3 * s, an - .55, an + .55); c.stroke(); }
    glow(c, q.x, q.y, 5 * s, TM_WHITE, .9 * al); } });
}
// square "data" motes: stream from a point (up, or toward another point)
function tmBits(from, n, { to = null, rgb = TM_LIGHT, ms = 600, s = 1, spread = 18, up = 70 } = {}) {
  for (let i = 0; i < n; i++) { const x0 = from.x + rnd(-spread, spread) * s, y0 = from.y + rnd(-spread, spread) * s * .6, del = rnd(0, ms * .35), life = ms, sz = rnd(2, 4) * s, tx = to ? to.x + rnd(-6, 6) * s : x0 + rnd(-10, 10) * s, ty = to ? to.y + rnd(-6, 6) * s : y0 - up * s * rnd(.6, 1.2);
    addP("hit", { x: x0, y: y0, life, draw: (c, p, u) => { const v = Math.max(0, (u * life - del) / (life - del)); if (v <= 0) return; const e = to ? EASE.inCubic(v) : EASE.outCubic(v), x = lerp(x0, tx, e), y = lerp(y0, ty, e), al = Math.sin(v * Math.PI);
      glow(c, x, y, sz * 2.4, rgb, .5 * al); c.fillStyle = `rgba(${TM_WHITE},${.9 * al})`; c.fillRect(x - sz / 2, y - sz / 2, sz, sz); } }); }
}
// motes that spiral from a body into the seal (recruit / recall)
function tmSpiral(from, a, n, { rgb, ms = 700, s = 1, r0 = 40 } = {}) {
  for (let i = 0; i < n; i++) { const ph = rnd(0, Math.PI * 2), x0 = from.x + rnd(-r0, r0) * s, y0 = from.y + rnd(-r0 * 1.4, r0) * s, del = rnd(0, ms * .3), sz = rnd(2.5, 4.5) * s;
    addP("hit", { x: x0, y: y0, life: ms, draw: (c, p, u) => { const v = Math.max(0, (u * ms - del) / (ms - del)); if (v <= 0) return; const q = tmSealPt(a), e = EASE.inCubic(v), rr = (1 - e) * 46 * s,
      x = lerp(x0, q.x, e) + Math.cos(ph + v * 9) * rr, y = lerp(y0, q.y, e) + Math.sin(ph + v * 9) * rr * .5, al = Math.min(1, v * 5);
      glow(c, x, y, sz * 3, rgb, .6 * al); c.fillStyle = `rgba(${TM_WHITE},${al})`; c.fillRect(x - sz / 2, y - sz / 2, sz, sz); } }); }
  return wait(ms);
}
// a creature phantom: the creature's battler as a translucent copy with an attitude rim light, on the actor layer
function tmPhantom(art, x, y, { rgb = TM_LIGHT, op = .72, z = null, dir = -1, rim = true, scale = 1 } = {}) {
  const h = (art.hb || 202) * tokenScaleAt(y) * scale;
  const sp = sprite(art.src, $("factors"), { x, y, h, flip: dir * (art.nat || 1), opacity: op, z: z == null ? Math.round(y) : z,
    filter: rim ? `drop-shadow(0 0 2px rgba(${rgb},1)) drop-shadow(0 0 10px rgba(${rgb},.85)) saturate(.7) brightness(1.25)` : "" });
  sp.el.style.transformOrigin = "50% 100%"; sp.art = art; return sp;
}
const tmGone = (sp, ms = 200) => sp.fade(0, ms).then(() => sp.remove()).catch(() => sp.remove());
// a phantom rises out of the seal behind the Tamer (grows up from its feet while bits stream out of the seal)
async function tmRise(C, a, art, att, ms, { dx = 70, dy = -26, toward = null } = {}) {
  const x = OX(a) - face(a) * dx * a.s, y = OY(a) + dy * a.s, dir = toward ? tmDir(x, OX(toward), face(a)) : face(a), ph = tmPhantom(art, x, y, { rgb: att.rgb, op: 0, z: Math.round(OY(a)) - 2, dir }); ph.dir = dir;
  ph.set({ sy: .05 }); tmBits(tmSealPt(a), nP(C, 14), { to: { x, y: y - ph.h * .4 }, rgb: att.rgb, ms: ms * .8, s: a.s });
  await wait(ms * .3); sfx("Up1", .28);
  await tween(ms * .7, EASE.outBack, (t) => ph.set({ sy: Math.max(.05, t), opacity: .72 * Math.min(1, t * 1.6) }));
  return ph;
}
// the talk knot over the creature: a ring of 4 sections (the Negotiation Clock), filled ones in the attitude colour
function tmKnot(t, K) {
  addP("hit", { x: 0, y: 0, life: 60000, draw: (c, p, u) => { if (K.off) { p.dead = true; return; } const h = tmHead(t), x = h.x, y = h.y - 22 * t.s, R = 21 * t.s, ms = p.t,
    al = Math.min(1, ms / 220) * (K.fade != null ? Math.max(0, 1 - (ms - K.fade) / 260) : 1); if (K.fade != null && al <= 0) { p.dead = true; return; }
    glow(c, x, y, R * 1.8, K.rgb, .22 * al);
    for (let i = 0; i < 4; i++) { const a0 = -Math.PI / 2 + i * Math.PI / 2 + .12, a1 = a0 + Math.PI / 2 - .24, on = i < K.filled, pop = K.popAt && K.popAt[i] != null ? Math.max(0, 1 - (ms - K.popAt[i]) / 360) : 0;
      c.strokeStyle = on ? `rgba(${K.rgb},${al})` : `rgba(${TM_BONE},${.35 * al})`; c.lineWidth = (on ? 4.5 : 2.5) * t.s + pop * 4 * t.s; c.beginPath(); c.arc(x, y, R + pop * 5 * t.s, a0, a1); c.stroke();
      if (pop > 0) glow(c, x + Math.cos((a0 + a1) / 2) * R, y + Math.sin((a0 + a1) / 2) * R, 16 * t.s * pop, K.rgb, .9 * pop); }
    if (K.full) { const f = Math.max(0, 1 - (ms - K.full) / 600); if (f > 0) { glow(c, x, y, R * 3 * (1.4 - f * .4), K.rgb, .6 * f); c.strokeStyle = `rgba(${TM_WHITE},${f})`; c.lineWidth = 2; c.beginPath(); c.arc(x, y, R * (2.2 - f), 0, Math.PI * 2); c.stroke(); } }
    K.ms = ms; } });
}
// the attitude gesture: how the creature answers each pulse (no words: body language + its colour)
async function tmGesture(t, att, a) { const toT = Math.sign(OX(a) - OX(t)) || 1;
  flashActor(t, att.hex, 300).catch(() => {});
  if (att.k === "eager") { await liftTo(t, 18 * t.s, 130, EASE.out); await liftTo(t, 0, 160, EASE.in); squash(t, 1.12, .9, 90).then(() => squash(t, 1, 1, 160)).catch(() => {}); }
  else if (att.k === "angry") { await lean(t, 9 * toT, 120); shake(2, 120); sfx("Monster2", .12); await lean(t, 0, 220); }
  else if (att.k === "sneaky") { const x0 = t.dx, y0 = t.dy; await slide(t, x0 - toT * 14 * t.s, 160, y0 + 10 * t.s); await slide(t, x0, 220, y0); }
  else { lean(t, -8 * toT, 140).catch(() => {}); await bbShiver(t, 300); await lean(t, 0, 200); }
}
// the family opener: hand to the belt, the seal clicks open, its four quarters spread
async function tmOpen(C, { snd = "Switch1" } = {}) { const a = TM(), ms = tv(C, "open");
  sfx(snd, .35); sfx("Magic1", .14); lean(a, -5 * face(a), ms * .4).catch(() => {}); tmSeal(a, ms + 260);
  tmBits(tmSealPt(a), nP(C, 8), { rgb: TM_LIGHT, ms: ms + 200, s: a.s, spread: 8, up: 50 }); flashActor(a, "#ffe2a0", ms).catch(() => {});
  await wait(ms); lean(a, 0, 160).catch(() => {}); }
const tmOpenT = () => T("open", "Seal opens (ms)", 340, 180, 700, 10);
// the universal buff beat (affinity change): 051_powerup + Powerup, with a ring in the resisted element's colour wrapping the Tamer
async function tmAffinity(C, a, el) { const rgb = TM_EL_RGB[el] || TM_LIGHT, f = feet(a), L = tv(C, "wrap");
  clip("051_powerup_1", f, { scale: tokenScaleAt(OY(a)) }); sfx("Powerup", .4);
  for (let i = 0; i < 2; i++) addP("hit", { x: f.x, y: f.y, life: L, draw: (c, p, u) => { const v = Math.max(0, Math.min(1, u * 1.3 - i * .25)), y = lerp(f.y, f.y - hgt(a) * .7, EASE.outCubic(v)), R = wid(a) * (.62 - v * .12), al = Math.sin(v * Math.PI);
    c.strokeStyle = `rgba(${rgb},${.95 * al})`; c.lineWidth = 4 * a.s; c.beginPath(); c.ellipse(p.x, y, R, R * .3, 0, 0, Math.PI * 2); c.stroke(); glow(c, p.x, y, R * .6, rgb, .25 * al); } });
  flashActor(a, `rgb(${rgb})`, 420).catch(() => {}); twinkles(tmChest(a), { n: 6, r: 40 * a.s, rgb }); await wait(L); }

// ───────── 1. Negotiate: the talk (each Objective action) — r2: no tether. Keren walks up, the camera isolates the creature,
// it steps up, and it talks in the game's system message window. Ends on the verdict, then everything goes back to the rest
// framing so tm_recruit (Pay / Refuse, approved r1) chains straight on.
// The creature's lines, one bank per attitude (EDIT HERE). talk = its opening (1-2 boxes); recruit / refuse / angry = the verdict box;
// price = what it asks once the clock is full (the attitude's cost: Eager MP, Angry HP, Sneaky zenit, Scared an item), answered Pay / Refuse in the window.
// TM_CHOICES = the two answer rows (the game's own labels for Pay / Refuse).
// In the game the bank comes from the creature (research/tamer.md step 6: "a short creature line from its attitude bank").
const TM_LINES = {
  eager: { talk: ["Oh? A human who talks first. That's new.", "You smell like snacks. Or a plan. Either works."],
    recruit: "Fine, fine, I'm in! Don't make it boring.", price: "Lend me a bit of that spark of yours. Just a bit.", refuse: "Hmm... nah. You blinked too much.", angry: "You lied! I can always tell!" },
  angry: { talk: ["Hah? You want to TALK? Now?", "Three words. Make them good ones."],
    recruit: "...Tch. I like your nerve. The rest of you, we'll see.", price: "Blood first. Yours. Then we talk.", refuse: "Waste of my time. Get lost.", angry: "That's it. The talker gets eaten first!" },
  sneaky: { talk: ["Ehehe... you want something. Everyone wants something.", "What's in it for me? Shiny things count."],
    recruit: "Deal. ...You didn't read the small print, did you?", price: "Coins. Shiny ones. And I'm counting.", refuse: "Not today. Maybe I'll take your boots tomorrow.", angry: "Oops. Wrong answer!" },
  scared: { talk: ["D-don't come closer! ...Okay, a little closer.", "You won't hit me? ...Promise?"],
    recruit: "I'll come. Just... you walk in front, alright?", price: "Give me something to hold on to... anything?", refuse: "No no no. I'm going back under my rock.", angry: "S-stay back! I bite when I'm scared!" },
};
const TM_OUT = ["recruit", "refuse", "angry"];
const TM_CHOICES = ["Pay", "Refuse"];
// ── the system message window. Page: a panel on the screen layer (bottom-middle). Game: TF_GAME.msg(op, data) drives the
// battle's own message window (ops: open {name, att, rgb, clock}, say {text, charMs}, clock {filled, full}, close). Every op is also
// traced ("msg") so the timeline carries it. Timing is the same on both hosts: the move waits, the window only shows.
function tmMsg(name, att, clock = 0) {
  const S = { el: null, txt: null, mark: null, pips: [] }, page = TF_PAGE && !FAST;
  const hook = (op, d = {}) => { traceEv("msg", { op, ...d }); if (!TF_PAGE && TF_GAME && typeof TF_GAME.msg === "function") TF_GAME.msg(op, d); };
  const el = (p, css, txt) => { const d = document.createElement("div"); Object.assign(d.style, { position: "absolute", pointerEvents: "none" }, css); if (txt != null) d.textContent = txt; p.appendChild(d); return d; };
  S.open = async (ms) => { hook("open", { name, att: att.k, rgb: att.rgb, clock });
    if (page) { const w = Math.round(W * .6), h = Math.round(H * .14);
      // page: just above the battle HUD strip (the HUD sits over the screen layer); the game's own window has its own place
      S.el = el($("screen"), { left: "50%", bottom: Math.round(H * .275) + "px", width: w + "px", height: h + "px", transform: "translate(-50%, 18px)", opacity: 0, zIndex: 30 });
      // the panel: dark glass, brass rule, chamfered corners (top-left + bottom-right), a faint inner line
      el(S.el, { inset: "0", background: "linear-gradient(180deg, rgba(22,16,28,.95), rgba(10,8,16,.95))", clipPath: "polygon(18px 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%, 0 18px)" });
      el(S.el, { inset: "0", border: `2px solid rgba(${TM_BRASS},.95)`, clipPath: "polygon(18px 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%, 0 18px)", boxShadow: `inset 0 0 0 5px rgba(10,8,16,.95), inset 0 0 0 6px rgba(${TM_BRASS},.35)` });
      el(S.el, { left: "0", top: "18px", bottom: "0", width: "5px", background: `rgb(${att.rgb})` });
      // name tab: a slanted plate above the panel's left edge, the attitude colour as its edge
      const tab = el(S.el, { left: "26px", top: "-22px", height: "30px", padding: "0 22px 0 16px", background: "rgba(14,10,20,.97)", borderTop: `2px solid rgba(${TM_BRASS},.95)`, borderLeft: `6px solid rgb(${att.rgb})`,
        transform: "skewX(-14deg)", display: "flex", alignItems: "center" });
      el(tab, { position: "relative", transform: "skewX(14deg)", font: "600 17px 'Trebuchet MS', 'Segoe UI', sans-serif", letterSpacing: ".06em", color: `rgb(${TM_BONE})` }, name);
      // the Negotiation Clock as 4 small pips at the panel's top right
      for (let i = 0; i < 4; i++) S.pips.push(el(S.el, { right: (22 + (3 - i) * 20) + "px", top: "12px", width: "12px", height: "12px", transform: "rotate(45deg)", border: `1.5px solid rgba(${TM_BRASS},.9)`,
        background: i < clock ? `rgb(${att.rgb})` : "rgba(0,0,0,.4)", boxShadow: i < clock ? `0 0 6px rgba(${att.rgb},.8)` : "none" }));
      S.txt = el(S.el, { left: "34px", right: "130px", top: "26px", font: "500 23px 'Trebuchet MS', 'Segoe UI', sans-serif", lineHeight: "1.45", color: `rgb(${TM_WHITE})`, textShadow: "0 2px 0 rgba(0,0,0,.6)" }, "");
      // the "more" marker: a still brass triangle, shown when a box has finished (no blinking)
      S.mark = el(S.el, { right: "26px", bottom: "20px", width: "0", height: "0", borderLeft: "8px solid transparent", borderRight: "8px solid transparent", borderTop: `10px solid rgb(${TM_BRASS})`, opacity: 0 }); }
    sfx("BattleCursor_2", .22, .8);
    await tween(ms, EASE.outCubic, (u) => { if (S.el) { S.el.style.opacity = u; S.el.style.transform = `translate(-50%, ${(1 - u) * 18}px)`; } }); };
  // one box: the letters type on (a soft tick every 3 letters), then the marker shows and the box holds
  S.say = async (text, charMs, hold) => { hook("say", { text, charMs }); if (S.txt) S.txt.textContent = ""; if (S.mark) S.mark.style.opacity = 0;
    const L = text.length * charMs; tween(L, EASE.lin, (u) => { if (S.txt) S.txt.textContent = text.slice(0, Math.ceil(u * text.length)); }).catch(() => {});
    for (let i = 0; i < text.length; i += 3) { if (text[i] !== " ") sfx("BattleCursor_2", .06, 1.7); await wait(3 * charMs); }
    if (S.txt) S.txt.textContent = text; if (S.mark) S.mark.style.opacity = 1; await wait(hold); };
  S.fill = (i, full) => { hook("clock", { filled: i + 1, full: !!full }); const p = S.pips[i]; if (!p) return;
    p.style.background = `rgb(${att.rgb})`; p.style.boxShadow = `0 0 10px rgba(${att.rgb},1)`; tween(360, EASE.outBack, (u) => p.style.transform = `rotate(45deg) scale(${1.7 - .7 * u})`).catch(() => {});
    if (full) for (const q of S.pips) tween(500, EASE.out, (u) => q.style.boxShadow = `0 0 ${18 - 10 * u}px rgba(${att.rgb},1)`).catch(() => {}); };
  // the window shakes once with the creature (Angry)
  S.jolt = () => { if (S.el) tween(240, EASE.lin, (u) => S.el.style.transform = `translate(calc(-50% + ${Math.sin(u * 30) * 7 * (1 - u)}px), 0)`).catch(() => {}); };
  // the answer rows (clock full): a small brass plate above the panel's right end, a still cursor; it moves to the picked row, which flashes once
  S.choose = async (opts, pick, dwell) => { hook("choice", { opts, pick }); let box = null, cur = null; const rows = [];
    if (S.el) { box = el(S.el, { right: "18px", bottom: "calc(100% + 10px)", width: "150px", padding: "8px 0", background: "rgba(14,10,20,.96)", border: `2px solid rgba(${TM_BRASS},.95)`, opacity: 0 });
      opts.forEach((o, i) => rows.push(el(box, { position: "relative", height: "30px", lineHeight: "30px", paddingLeft: "34px", font: "600 19px 'Trebuchet MS', 'Segoe UI', sans-serif", color: `rgb(${TM_BONE})` }, o)));
      cur = el(box, { left: "12px", top: "19px", width: "0", height: "0", borderTop: "7px solid transparent", borderBottom: "7px solid transparent", borderLeft: `11px solid rgb(${att.rgb})` }); }
    sfx("BattleCursor_2", .22); await tween(160, EASE.outCubic, (u) => { if (box) { box.style.opacity = u; box.style.transform = `translateY(${(1 - u) * 8}px)`; } });
    await wait(dwell); if (pick > 0) { sfx("BattleCursor_2", .2, 1.15); await tween(110, EASE.out, (u) => { if (cur) cur.style.top = (19 + 30 * pick * u) + "px"; }); await wait(dwell * .6); }
    sfx(pick ? "Cancel1" : "Coin", .3); const r = rows[pick];
    await tween(260, EASE.out, (u) => { if (r) { r.style.background = `rgba(${att.rgb},${.85 * (1 - u)})`; r.style.color = u < .5 ? "#fff" : `rgb(${TM_BONE})`; } });
    if (r) r.style.background = `rgba(${att.rgb},.25)`; await wait(220); };
  S.close = async (ms) => { hook("close"); if (S.mark) S.mark.style.opacity = 0; await tween(ms, EASE.in, (u) => { if (S.el) { S.el.style.opacity = 1 - u; S.el.style.transform = `translate(-50%, ${u * 14}px)`; } }); if (S.el) S.el.remove(); S.el = null; };
  return S;
}
// a walk: small steps with a bob and a soft footstep per step (depth scale follows the floor row like moveActor)
async function tmWalk(a, x, y, ms, steps = 4, vol = .16) { const x0 = OX(a), y0 = OY(a);
  (async () => { for (let i = 0; i < steps; i++) { sfx("SE_footstamp2", vol, 1.15); await wait(ms / steps); } })().catch(() => {});
  await tween(ms, EASE.sine, (u) => { const nx = lerp(x0, x, u), ny = lerp(y0, y, u); a.s = tokenScaleAt(ny); a.el.style.zIndex = Math.round(ny); setPos(a, nx - a.x, ny - a.y, -Math.abs(Math.sin(u * Math.PI * steps)) * 4 * a.s); }); }
// everyone on the field except these (dimmed while the camera isolates the talk); keeps each one's own opacity to restore it
const tmOthers = (...keep) => [...new Set([...tfAllies(), ...tfFoes(), ...(TF_PAGE ? Object.values(ACT) : [])])].filter((o) => o && !keep.includes(o) && o.el);
function tmDimOthers(C, keep, to, ms) { if (to < 1) C.dimmed = tmOthers(...keep).map((o) => ({ o, op: +(o.el.style.opacity || 1) })).filter((d) => d.op > 0);
  return Promise.all((C.dimmed || []).map((d) => fadeActor(d.o, to < 1 ? d.op * to : d.op, ms))); }

def("tm_negotiate", { who: "keren", boss: "tam", foes: 1, name: "Negotiate · the talk", icon: "ic_negotiate", tag: "Objective · recruit a soldier creature · fill a 4-section Negotiation Clock · DL 10 + its level − yours",
  intro: "The Tether Seal clicks open and Keren walks up to the creature, weapon lowered. The camera leaves the battle behind: it closes in until the creature fills the frame and everyone else fades into the dark. The creature steps up to meet her and talks in the game's message window, answering with its body as it speaks. Then the verdict: it agrees (a Negotiation Clock pip lights up), turns its back and steps away, or loses its temper and lunges at her.",
  rules: "The ◆ beat is the verdict landing: Recruit = the clock pip fills (the full clock hands over to 'Negotiate · recruited or refused'); Refuse = it turns away; Angry = it lunges (no damage of its own, just the threat). After it the window closes and the camera pulls back to the normal battle framing, everyone in their places, so the closing move chains straight on. The lines are the creature's attitude bank (editable list in the code).",
  tune: [TO("att", "Attitude (its lines + colour)", TM_ATT_OPTS, 0), TO("out", "Verdict", ["Recruit (clock fills)", "Refuse (turns away)", "Angry (lunges)"], 0), T("before", "Clock pips already lit", 3, 0, 3, 1), TO("ans", "Clock full: the answer", ["Pay", "Refuse"], 0), T("lines", "Opening boxes", 2, 1, 2, 1),
    tmOpenT(), T("walk", "Walk up (ms)", 900, 400, 1600, 20), T("steps", "Footsteps", 5, 2, 9, 1), T("gap", "Stops this far from it (px)", 230, 140, 400, 5),
    T("zoom", "Camera push (x)", 1.75, 1.2, 3, .05), T("camoff", "Camera aim: toward Keren (px)", 55, -40, 160, 5), T("camy", "Camera aim: height on its body (0 feet, 1 head)", .04, 0, .8, .02), T("dim", "Field dim (0-1)", .55, 0, .9, .05), T("fade", "Others fade to (0-1)", .12, 0, .6, .02),
    T("up", "It steps up (px)", 45, 0, 120, 5), T("upms", "Step up (ms)", 380, 150, 800, 10),
    T("win", "Window slides in (ms)", 220, 100, 500, 10), T("char", "Letter speed (ms)", 26, 12, 70, 2), T("box", "Box hold (ms)", 700, 300, 1800, 20),
    T("dwell", "Answer cursor dwell (ms)", 520, 200, 1200, 20), T("lunge", "Angry lunge (px)", 90, 30, 200, 5), T("back", "Pull back to the battle (ms)", 700, 300, 1400, 20), T("hold", "Hold after (ms)", 250, 0, 1000, 20)],
  beats: [
    { name: "Seal opens", note: "hand to the belt, the Tether Seal clicks open (the class opener)", run: async (C) => { const a = TM(), t = tmFoe(); tmReset(a, t); await tmOpen(C); } },
    { name: "Walks up", note: "she walks toward it (DashA, footsteps), weapon lowered; the camera starts to close in, the field and everyone else fade back", run: async (C) => { const a = TM(), t = tmFoe(), dir = tmDir(OX(t), OX(a), -face(t)), ms = tv(C, "walk");
      C.dir = dir; sfx("DashA", .28); dustBurst(feet(a), { n: 5, s: a.s * .6 });
      const gx = OX(t) + dir * tv(C, "gap") * t.s, gy = OY(t) + 6 * t.s, up = tv(C, "up") * t.s;
      const cam = { x: OX(t) + dir * (up * .5 + tv(C, "camoff") * t.s), y: OY(t) - hgt(t) * tv(C, "camy"), z: tv(C, "zoom") };
      lean(a, 3 * dir, 200).catch(() => {});
      await Promise.all([tmWalk(a, gx, gy, ms, tv(C, "steps")), FCAM.to(cam, ms + tv(C, "upms"), EASE.sine), fdim(tv(C, "dim"), ms), tmDimOthers(C, [a, t], tv(C, "fade"), ms * .8)]);
      lean(a, 0, 160).catch(() => {}); } },
    { name: "It steps up", note: "the creature steps up to meet her; the camera settles on it alone", run: async (C) => { const t = tmFoe(), up = tv(C, "up") * t.s;
      sfx("DashA", .18, .9); squash(t, 1.06, .94, 90).then(() => squash(t, 1, 1, 200)).catch(() => {});
      await moveActor(t, OX(t) + C.dir * up, OY(t), tv(C, "upms"), EASE.out, { hop: 6 * t.s }); sfx("SE_footstamp2", .2); await wait(120); } },
    { name: "It talks", note: "the message window slides in with its name; its opening boxes type on while it answers with its body", run: async (C) => { const a = TM(), t = tmFoe(), att = tmAtt(C), L = TM_LINES[att.k];
      C.msg = tmMsg(tmName(t), att, tv(C, "before")); await C.msg.open(tv(C, "win"));
      for (let i = 0; i < tv(C, "lines"); i++) { tmGesture(t, att, a).catch(() => {}); await C.msg.say(L.talk[i], tv(C, "char"), tv(C, "box")); } } },
    { name: "The verdict", gate: true, note: "Recruit: its verdict box, then a clock pip fills (chime) · Refuse: it turns its back and steps away · Angry: it lunges at her", run: async (C) => { const a = TM(), t = tmFoe(), att = tmAtt(C), out = TM_OUT[tv(C, "out")], line = TM_LINES[att.k][out];
      if (out === "angry") { sfx("Monster2", .3); flashActor(t, "#e83848", 300).catch(() => {}); C.msg.say(line, tv(C, "char") * .8, 0).catch(() => {}); await wait(Math.min(420, line.length * tv(C, "char") * .5));
        markGate(); sfx("DashA", .4); const x0 = OX(t), z0 = FCAM.z; lean(t, 10 * C.dir, 90).catch(() => {});
        await moveActor(t, x0 + C.dir * tv(C, "lunge") * t.s, OY(t), 150, EASE.in); shake(6, 220).catch(() => {}); C.msg.jolt(); sfx("SE_BTL_HitBlowM", .35);
        FCAM.to({ z: z0 * 1.08 }, 80, EASE.out).then(() => FCAM.to({ z: z0 }, 300, EASE.sine)).catch(() => {});
        hitReact(a, "light"); slide(a, a.dx + C.dir * 30 * a.s, 200, a.dy, EASE.out).catch(() => {}); dustBurst(feet(a), { n: 6, s: a.s * .7 });
        await moveActor(t, x0, OY(t), 320, EASE.sine); lean(t, 0, 200).catch(() => {}); await wait(Math.max(0, line.length * tv(C, "char") * .8 - 400) + tv(C, "box")); return; }
      await C.msg.say(line, tv(C, "char"), 120);
      if (out === "refuse") { markGate(); sfx("Cancel1", .3); flashActor(t, "#999", 300).catch(() => {}); await wait(120);
        sfx("DashA", .2); t.flip = -t.flip; setPos(t, t.dx, t.dy); C.turned = true;
        await Promise.all([moveActor(t, OX(t) - C.dir * tv(C, "up") * 1.6 * t.s, OY(t), 420, EASE.out, { hop: 5 * t.s }), FCAM.to({ z: Math.max(1, FCAM.z * .8) }, 520, EASE.sine)]);
        await wait(tv(C, "box") * .6); return; }
      const n = tv(C, "before"), full = n + 1 >= 4; markGate(); C.msg.fill(n, full); sfx("Success_1", .3); sfx("clock_advance", .25);
      twinkles(tmHead(t), { n: 5, r: 26 * t.s, rgb: att.rgb }); lean(t, 12 * C.dir, 220).then(() => lean(t, 0, 260)).catch(() => {});
      if (full) { await wait(220); sfx("clock_success", .3); flashActor(t, att.hex, 420).catch(() => {}); await wait(tv(C, "box") * .5);
        // the clock is full: it names its price and the answer is picked in the window (the closing move plays the payment / the walk-off)
        await C.msg.say(TM_LINES[att.k].price, tv(C, "char"), 80); await C.msg.choose(TM_CHOICES, tv(C, "ans"), tv(C, "dwell")); return; }
      await wait(tv(C, "box")); } },
    { name: "Back to the battle", note: "the window closes; the camera pulls back to the battle framing, the field returns, both walk back to their places (the hand-off frame for the closing move)", run: async (C) => { const a = TM(), t = tmFoe(), ms = tv(C, "back");
      if (C.msg) await C.msg.close(180);
      if (C.turned) { await wait(80); t.flip = -t.flip; setPos(t, t.dx, t.dy); }
      sfx("DashA", .18, .9);
      await Promise.all([FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, ms, EASE.sine), fdim(0, ms), tmDimOthers(C, [a, t], 1, ms), goHome(a, ms, { hop: 6 }), goHome(t, ms * .85, { hop: 4 })]);
      lean(a, 0, 120).catch(() => {}); await wait(tv(C, "hold")); } },
  ] });

// ───────── 2. Negotiate: closing (the clock is full; Pay → recruited, Refuse → it leaves)
def("tm_recruit", { who: "keren", boss: "tam", foes: 1, name: "Negotiate · recruited or refused", icon: "ic_negotiate", tag: "Clock full · pay the attitude's cost (MP · HP · zenit · IP) → recruited · refuse → it leaves the scene",
  intro: "Pay: the price leaves Keren in the attitude's form (amber MP light, crimson HP, a few coins, or a small item), the creature bows, breaks into motes in its colour and they spiral into the Tether Seal; the seal flashes and a small card-shaped glint pops out and back with a jelly bounce. Refuse: the creature's light flares once, it turns its back and walks off the edge of the field.",
  rules: "The ◆ beat is the seal catching the creature (Pay; the game moves it into the stock and off the board) or the turn away (Refuse; it leaves the scene, no rewards). The cost roll and the Pay / Refuse buttons are the drawer's, before this plays.",
  tune: [TO("att", "Attitude (sets the cost)", TM_ATT_OPTS, 0), TO("out", "Outcome", ["Pay: recruited", "Refuse: it leaves"], 0), T("cost", "Cost shown (page)", 15, 1, 300, 1), tmOpenT(),
    T("pay", "The price flies (ms)", 560, 250, 1000, 10), T("bow", "Bow (ms)", 420, 200, 800, 10), T("spiral", "Into the seal (ms)", 760, 400, 1400, 20), T("card", "Card glint (ms)", 620, 300, 1200, 20), T("walk", "Walks off (ms)", 900, 400, 1600, 20), T("hold", "Hold after (ms)", 500, 150, 1200, 20), tmTPE()],
  beats: [
    ...ccSI("the full clock (the drawer rolls the cost; Pay or Refuse)", async (C) => { const a = TM(), t = tmFoe(), att = tmAtt(C); tmReset(a, t); const K = { rgb: att.rgb, filled: 4, popAt: [] }; tmKnot(t, K); await wait(60); K.full = K.ms; sfx("clock_success", .25); await wait(500); K.fade = K.ms; await wait(300); K.off = true; }),
    { name: "Seal opens", note: "the class opener", run: async (C) => { tmReset(TM(), tmFoe()); await tmOpen(C); } },
    { name: "The price / the flare", note: "Pay: the cost leaves Keren toward the creature in the attitude's form · Refuse: the creature's light flares, it shakes its head", run: async (C) => { const a = TM(), t = tmFoe(), att = tmAtt(C), ms = tv(C, "pay");
      if (tv(C, "out") === 1) { sfx("Cancel1", .25); flashActor(t, att.hex, 400).catch(() => {}); tmGlowBurst(t, att.rgb); await lean(t, 7, 110); await lean(t, -7, 140); await lean(t, 0, 120); await wait(160); return; }
      const k = att.k, from = tmChest(a), to = tmChest(t);
      if (k === "sneaky") { sfx("Coin", .3); coinsTo(hand(a), to, 5, ms); }
      else if (k === "scared") { sfx("Item1", .3); fly(hand(a), to, { ms, arc: 80, draw: (c) => { glow(c, 0, 0, 16 * a.s, TM_BRASS, .6); c.fillStyle = `rgba(${TM_BONE},1)`; c.fillRect(-5 * a.s, -6 * a.s, 10 * a.s, 12 * a.s); c.strokeStyle = `rgba(${TM_BRASS},1)`; c.lineWidth = 1.5; c.strokeRect(-5 * a.s, -6 * a.s, 10 * a.s, 12 * a.s); } }).catch(() => {}); }
      else { const rgb = k === "eager" ? "120,190,255" : "235,60,70"; sfx(k === "eager" ? "Magic1" : "Absorb1", .28); flashActor(a, k === "eager" ? "#80c0ff" : "#ff5060", 300).catch(() => {});
        for (let i = 0; i < nP(C, 10); i++) (async () => { await wait(i * ms * .04); homing("hit", { x: from.x + rnd(-14, 14) * a.s, y: from.y + rnd(-20, 14) * a.s }, to, rgb, { ms: ms * .7, arc: 70, r: 4 * a.s }); })().catch(() => {});
        if (TF_PAGE) gameNum(a, tv(C, "cost"), { kind: "loss", resource: k === "eager" ? "mp" : "hp" }); }
      await wait(ms); twinkles(to, { n: 5, r: 24 * t.s, rgb: att.rgb }); } },
    { name: "Into the seal / turns away", gate: true, note: "Pay: it bows, breaks into motes that spiral into the seal; the seal flashes and a card glint pops out and back · Refuse: it turns its back and walks off the edge", run: async (C) => { const a = TM(), t = tmFoe(), att = tmAtt(C);
      if (tv(C, "out") === 1) { markGate(); sfx("DashA", .25); t.flip = -(t.baseFlip || t.flip); setPos(t, t.dx, t.dy); await wait(160); const W0 = tv(C, "walk");
        fadeActor(t, 0, W0).catch(() => {}); await slide(t, t.dx - 520, W0, t.dy, EASE.in); await wait(tv(C, "hold")); if (TF_PAGE) { await wait(200); tmReset(t); } return; }
      const toT = Math.sign(OX(a) - OX(t)) || 1; sfx("Flower", .3); await lean(t, 24 * toT, tv(C, "bow"), EASE.out); squash(t, 1, .92, 200).catch(() => {}); await wait(120);
      sfx("Absorb1", .25); fadeActor(t, 0, tv(C, "spiral") * .55).catch(() => {}); flashActor(t, att.hex, 300).catch(() => {});
      await tmSpiral(tmChest(t), a, nP(C, 28), { rgb: att.rgb, ms: tv(C, "spiral"), s: t.s, r0: 34 });
      markGate(); sfx("Success_3", .35); tmSeal(a, 520, { open: 1.4, k: 1.2 }); ring(tmSealPt(a), { rgb: att.rgb, r0: 6, r1: 70, ms: 420, w: 3, s: a.s, layer: "hit", sy: 1 }); flashActor(a, att.hex, 360).catch(() => {});
      tmCardGlint(a, att, tv(C, "card")); await wait(tv(C, "card")); await wait(tv(C, "hold")); if (TF_PAGE) tmReset(t); } },
  ] });
// a soft flare round a body
function tmGlowBurst(t, rgb) { const c0 = tmChest(t); addP("hit", { x: c0.x, y: c0.y, life: 520, draw: (c, p, u) => glow(c, p.x, p.y, 120 * t.s * (.6 + u * .5), rgb, .45 * (1 - u)) }); }
// the card-shaped glint that pops out of the seal and drops back (jelly)
function tmCardGlint(a, att, ms) { const s = a.s;
  addP("hit", { x: 0, y: 0, life: ms, draw: (c, p, u) => { const q = tmSealPt(a), up = Math.sin(Math.min(1, u * 1.25) * Math.PI), y = q.y - 46 * s * up,
    j = 1 + Math.exp(-u * 7) * Math.sin(u * 30) * .28, w = 16 * s * j, h = 22 * s / j, al = Math.min(1, u * 8) * Math.min(1, (1 - u) * 6);
    c.save(); c.translate(q.x, y); c.globalAlpha = al; glow(c, 0, 0, 30 * s, att.rgb, .6);
    c.fillStyle = "rgba(30,22,30,.92)"; c.strokeStyle = `rgba(${TM_BRASS},1)`; c.lineWidth = 1.6 * s; c.beginPath(); c.rect(-w / 2, -h / 2, w, h); c.fill(); c.stroke();
    c.fillStyle = `rgba(${att.rgb},1)`; c.fillRect(-w / 2 + 2 * s, -h / 2 + 2 * s, w - 4 * s, 4 * s); glow(c, 0, 2 * s, 5 * s, TM_WHITE, .9);
    c.restore(); c.globalAlpha = 1; } });
}

// ───────── 3. Creature Attack: the phantom strikes, then the affinity swap
def("tm_strike", { who: "keren", boss: "tam", foes: 1, name: "Creature Attack", icon: "ic_tamer", tag: "Attack · 10 MP · a recruited creature's basic attack with your Attributes · then your affinities match it until your next turn",
  intro: "The seal opens and a translucent copy of the creature, rimmed in its attitude colour, rises behind Keren. It lunges at the foe and plays its own attack, then flies back and sinks into the seal. As it settles, a ring in the colour of the element it resists wraps Keren: her affinities now match the creature's.",
  rules: "The ◆ beat is the creature's hit (the number lands there; a miss shows MISS). In the game the lunge + hit beat is the creature attack's own animation, played from the phantom. The affinity ring plays on hit and on miss (the book swaps affinities either way).",
  tune: [TO("att", "Attitude (rim light)", TM_ATT_OPTS, 1), TO("res", "Result", ["Hit", "Critical", "Miss"], 0), TO("el", "Attack element", TM_EL, 0), TO("rs", "Resisted element (the ring)", TM_EL, 1),
    tmOpenT(), T("rise", "Phantom rises (ms)", 520, 250, 1000, 10), T("dash", "Lunge (ms)", 300, 150, 600, 10), T("wrap", "Affinity ring (ms)", 760, 400, 1400, 20), T("dmg", "Damage shown (page)", 24, 1, 99, 1), T("hold", "Hold after (ms)", 400, 150, 1000, 20), tmTPE()],
  beats: [
    { name: "Seal opens", note: "the class opener", run: async (C) => { const a = TM(), t = tmFoe(); tmReset(a, t); C.r = moveCheck(t, () => ({ hit: tv(C, "res") !== 2, crit: tv(C, "res") === 1 })); await tmOpen(C); } },
    { name: "Phantom rises", note: "bits stream from the seal; the creature's copy grows up behind her", run: async (C) => { C.ph = await tmRise(C, TM(), tmArt("a"), tmAtt(C), tv(C, "rise"), { toward: tmFoe() }); await wait(120); } },
    { name: "Creature's attack", gate: true, note: "the phantom lunges and hits (game: the creature attack's own anim from the phantom)", run: async (C) => { const a = TM(), t = tmFoe(), ph = C.ph, el = TM_EL[tv(C, "el")], x0 = ph.x, y0 = ph.y, f = front(t, 84);
      // r2 facing: face the target before the lunge (screen side, not a fixed -1), keep that facing through the hit; the lean is mirrored by it
      const dir = tmDir(ph.x, OX(t), ph.dir || face(a)); ph.dir = dir; ph.set({ flip: dir * (ph.art.nat || -1) });
      sfx("DashA", .35); let on = true; (async () => { while (on) { const g = tmPhantom(ph.art, ph.x, ph.y, { rgb: tmAtt(C).rgb, op: .25, z: ph.z - 1, dir }); tmGone(g, 220); await wait(50); } })().catch(() => {});
      await ph.move(f.x, f.y, tv(C, "dash"), EASE.quad, 10); on = false; ph.set({ z: Math.round(f.y) + 2 });
      await tween(90, EASE.out, (u) => ph.set({ rot: 12 * dir * u })); sfx(el === "physical" ? "wslash" : "Magic1", .4); await tween(80, EASE.out, (u) => ph.set({ rot: 12 * dir - 26 * dir * u }));
      markGate(); if (!C.r.hit) { gameNum(t, 0, { kind: "miss" }); } else { clip(TM_EL_HIT[el], center(t), { scale: t.s * (C.r.crit ? 1.15 : .95), flip: dir > 0 }); hitReact(t, C.r.crit ? "strong" : "normal"); gameNum(t, tv(C, "dmg"), { element: el, crit: C.r.crit }); }
      await wait(260); ph.set({ rot: 0 }); C.home = { x: x0, y: y0 }; } },
    { name: "Back into the seal", note: "the phantom flies back and sinks into the seal as motes", run: async (C) => { const a = TM(), ph = C.ph;
      await ph.move(C.home.x, C.home.y, 300, EASE.quad, 6); ph.set({ z: Math.round(OY(a)) - 2 }); tmSpiral({ x: ph.x, y: ph.y - ph.h * .5 }, a, nP(C, 14), { rgb: tmAtt(C).rgb, ms: 420, s: a.s, r0: 26 });
      await tween(360, EASE.in, (u) => ph.set({ sy: 1 - u * .95, opacity: .72 * (1 - u) })); ph.remove(); sfx("Switch1", .25); tmSeal(a, 300, { open: .5 }); } },
    { name: "Affinity swap", note: "a ring in the resisted element's colour wraps her (game: the affinity change)", run: async (C) => { await tmAffinity(C, TM(), TM_EL[tv(C, "rs")]); await wait(tv(C, "hold")); } },
  ] });

// ───────── 4. All-Out Attack — r4: a parody of the original Persona 3 All-Out Attack (study: research/ref/P3-ALLOUT-STUDY.md).
// One idea, played for laughs: a quick cyan slash wipe, then Keren and her joining creatures pile into a big billowing cartoon dust
// cloud over the foe (cel-shaded cream puffs that boil and grow, yellow impact stars, bodies tumbling out of it, speed streaks, floor
// swirls), a soft white-out, and the number. Only the caster and her creatures (the All-Out Attack is the Tamer's stock), no lettering.
// HOST: the cloud is one "hit"-layer particle (field coords, over the battlers) drawn through an offscreen canvas so the puffs read as one
// translucent body; the slash wipe and white-out are "screen"-layer particles. Both layers exist on the page and in the game runtime.
const TM_P3 = { lit: "252,250,240", shade: "192,181,156", star: "247,236,154", starRim: "214,170,52", cyan: "190,228,238", streak: "255,190,70", ao: "168,156,132" };
// one screen-layer piece for ms (holds its last frame for a short tail so two pieces never leave a gap)
// the engine draws a layer newest-first, so anything added after the cloud would sit UNDER it: while a cloud is up, its stars/streaks/swirls
// ride on the cloud's own particle (drawn right after the puffs, on top); with no cloud they are ordinary "hit" particles
let TM_CS = null;
const tmFx = (p) => { const S = TM_CS; if (S && !S.off && S.popAt == null && S.ms != null) (S.fx = S.fx || []).push(Object.assign({ t0: S.ms }, p)); else addP("hit", p); };
const tmScr = (ms, draw) => addP("screen", { x: 0, y: 0, life: ms + 80, comp: "source-over", draw: (c, p, u) => { const t = Math.min(ms, u * (ms + 80)); c.save(); c.globalCompositeOperation = "source-over"; draw(c, t / ms, t); c.restore(); } });
// a yellow 8-point comic impact star with a darker rim: pops in, holds, shrinks out
function tmBang(x, y, R, life = 260) { const rot = rnd(0, Math.PI), sp = Array.from({ length: 16 }, (_, i) => (i % 2 ? rnd(.38, .5) : rnd(.8, 1.1)));
  tmFx({ x, y, life, comp: "source-over", draw: (c, p, u) => { const k = u < .2 ? EASE.outBack(u / .2) : u > .7 ? 1 - (u - .7) / .3 : 1; if (k <= 0) return;
    c.save(); c.globalCompositeOperation = "source-over"; c.translate(p.x, p.y); c.rotate(rot); const path = (s) => { c.beginPath(); for (let i = 0; i < 16; i++) { const an = i / 16 * Math.PI * 2, r = R * k * sp[i] * s; c[i ? "lineTo" : "moveTo"](Math.cos(an) * r, Math.sin(an) * r); } c.closePath(); };
    path(1.12); c.fillStyle = `rgb(${TM_P3.starRim})`; c.fill(); path(1); c.fillStyle = `rgb(${TM_P3.star})`; c.fill();
    c.strokeStyle = "rgba(70,60,40,.75)"; c.lineWidth = Math.max(1.2, R * .05); c.lineCap = "round"; c.beginPath(); for (let i = 0; i < 16; i += 2) { const an = i / 16 * Math.PI * 2; c.moveTo(Math.cos(an) * R * k * .95, Math.sin(an) * R * k * .95); c.lineTo(Math.cos(an) * R * k * 1.45, Math.sin(an) * R * k * 1.45); } c.stroke(); c.restore(); } }); }
// the dust cloud. S (live state): { R0, R1, grow, n, shade, op, swell, off, popAt }. A domed mass sitting on the floor (wider than tall):
// 3 big core billows, mid puffs round them, small puffs breaking off the edges and drifting out, dust wisps leaking from the base.
// Each puff = soft cel ball (lit cap top-left, shadow crescent lower-right) + an occlusion shadow it casts on the puffs behind it.
let TM_CLOUD = null;
function tmDustCloud(cx, cy, S) { TM_CS = S;
  const dome = (x) => .95 * Math.sqrt(Math.max(0, 1 - (x / 1.5) ** 2));
  const mk = (kind, now) => { const b = { kind, ph: rnd(0, 6), t0: now - (now ? 0 : rnd(0, 500)) };
    if (kind === "core") { b.r = rnd(.55, .75); b.x = rnd(-.55, .55); b.y = -b.r * rnd(.75, .95); b.dx = Math.sign(b.x) * rnd(.02, .08); b.dy = -rnd(0, .06); b.life = rnd(1500, 2200); }
    else if (kind === "mid") { b.x = rnd(-1.25, 1.25); b.r = rnd(.28, .44); const top = Math.max(b.r * .7, dome(b.x) - b.r * .6); b.y = -lerp(b.r * .65, top, rnd(0, 1)); b.dx = Math.sign(b.x || 1) * rnd(.06, .16); b.dy = -rnd(.02, .1); b.life = rnd(900, 1500); }
    else if (kind === "small") { const an = rnd(-Math.PI, 0); b.x = Math.cos(an) * 1.35; b.y = -dome(b.x) * rnd(.6, 1) - .05; b.r = rnd(.1, .2); b.dx = Math.cos(an) * rnd(.25, .45); b.dy = Math.sin(an) * rnd(.1, .25); b.life = rnd(600, 1000); }
    else { const sd = rnd(0, 1) < .5 ? -1 : 1; b.x = sd * rnd(.9, 1.3); b.y = -rnd(.04, .12); b.r = rnd(.08, .15); b.dx = sd * rnd(.5, .8); b.dy = -rnd(0, .05); b.life = rnd(700, 1100); }
    return b; };
  const n = Math.max(8, S.n), kinds = ["core", "core", "core", ...Array.from({ length: Math.round(n * .5) }, () => "mid"), ...Array.from({ length: n - 3 - Math.round(n * .5) }, () => "small"), "wisp", "wisp", "wisp", "wisp"];
  const P = kinds.map((k) => mk(k, 0));
  const mix = (a, b, k) => a.split(",").map((v, i) => Math.round(lerp(+v, +b.split(",")[i], k))).join(",");
  addP("hit", { x: cx, y: cy, life: 600000, comp: "source-over", draw: (c, p) => { if (S.off) { p.dead = true; return; } const ms = p.t, pop = S.popAt != null ? Math.min(1, (ms - S.popAt) / 280) : 0; if (pop >= 1) { p.dead = true; return; }
    const R = lerp(S.R0, S.R1, EASE.outCubic(Math.min(1, ms / S.grow))) * (1 + (S.swell || 0)) * (1 + pop * .5), g = Math.min(1, ms / 160);
    if (!TM_CLOUD) TM_CLOUD = document.createElement("canvas"); const o = TM_CLOUD; if (o.width !== W || o.height !== H) { o.width = W; o.height = H; } const q = o.getContext("2d"); q.clearRect(0, 0, W, H);
    const K = S.shade, lit = TM_P3.lit, mid = mix(lit, TM_P3.shade, K * .62), deep = mix(lit, TM_P3.shade, K * 1.15 > 1 ? 1 : K * 1.15), ao = TM_P3.ao;
    const live = P.map((b, i) => { let age = ms - b.t0; if (age > b.life) { P[i] = b = mk(b.kind, ms); age = 0; } const v = age / b.life;
      const env = b.kind === "core" ? Math.min(1, v / .25) ** .5 * (v > .85 ? 1 - (v - .85) / .15 * .25 : 1) : v < .2 ? EASE.outBack(v / .2) : v > .7 ? 1 - (v - .7) / .3 * (b.kind === "mid" ? .5 : 1) : 1;
      const al = b.kind === "wisp" ? Math.min(1, v * 4) * (1 - v) * 1.3 : 1;
      return { x: p.x + (b.x + b.dx * v) * R, y: p.y + (b.y + b.dy * v) * R, r: b.r * R * env * g * (1 + Math.sin(ms * .005 + b.ph) * .05), al: Math.min(1, al), rot: b.ph + v * (b.dx > 0 ? .6 : -.6) }; })
      .sort((a, b) => (a.y + a.r * .35) - (b.y + b.r * .35));
    for (const b of live) { if (b.r < 2) continue; q.globalAlpha = b.al;
      // occlusion: this puff darkens what is already behind it where they overlap
      const sg = q.createRadialGradient(b.x + b.r * .1, b.y + b.r * .15, b.r * .7, b.x + b.r * .1, b.y + b.r * .15, b.r * 1.25);
      sg.addColorStop(0, `rgba(${ao},${.6 * K})`); sg.addColorStop(1, `rgba(${ao},0)`); q.fillStyle = sg; q.beginPath(); q.arc(b.x + b.r * .1, b.y + b.r * .15, b.r * 1.25, 0, Math.PI * 2); q.fill();
      // the ball: lit cap toward the top-left (rolls a little as it drifts), mid body, shadow crescent lower-right
      const lx = b.x - Math.cos(.9 + b.rot * .2) * b.r * .38, ly = b.y - Math.sin(.9 + b.rot * .2) * b.r * .42;
      const bg = q.createRadialGradient(lx, ly, b.r * .05, lx, ly, b.r * 1.45);
      bg.addColorStop(0, `rgb(${lit})`); bg.addColorStop(.44, `rgb(${lit})`); bg.addColorStop(.5, `rgb(${mid})`); bg.addColorStop(.8, `rgb(${mid})`); bg.addColorStop(.92, `rgb(${deep})`); bg.addColorStop(1, `rgb(${deep})`);
      q.fillStyle = bg; q.beginPath(); q.arc(b.x, b.y, b.r, 0, Math.PI * 2); q.fill();
      // a faint partial rim on the shadow side only
      q.strokeStyle = `rgba(${ao},${.22 * K})`; q.lineWidth = 1.4; q.beginPath(); q.arc(b.x, b.y, b.r - .7, .05 * Math.PI, .75 * Math.PI); q.stroke(); }
    q.globalAlpha = 1;
    c.save(); c.globalCompositeOperation = "source-over"; const op = S.op * (1 - pop);
    c.globalAlpha = op * .45; c.filter = "blur(16px)"; c.drawImage(o, 0, 0); c.filter = "blur(1.2px)"; c.globalAlpha = op; c.drawImage(o, 0, 0); c.filter = "none"; c.restore();
    if (S.fx) S.fx = S.fx.filter((f) => { const u = (ms - f.t0) / f.life; if (u >= 1) return false; c.save(); f.draw(c, f, Math.max(0, u)); c.restore(); return true; });
    S.R = R; S.ms = ms; } });
}
// white swirl streaks sweeping along the floor round the cloud's base (one sweep each)
function tmSwirl(cx, cy, R, life = 700) { const dir = rnd(0, 1) < .5 ? 1 : -1, a0 = rnd(0, Math.PI * 2), rx = R * rnd(1.1, 1.5), ry = rx * .2, w = rnd(10, 20);
  tmFx({ x: cx, y: cy, life, comp: "source-over", draw: (c, p, u) => { const head = a0 + dir * u * Math.PI * 1.4, tail = head - dir * 1.3, al = Math.sin(u * Math.PI) * .5;
    c.save(); c.globalCompositeOperation = "source-over"; c.strokeStyle = `rgba(255,255,255,${al})`; c.lineCap = "butt";
    for (let i = 0; i < 10; i++) { const a = lerp(tail, head, i / 10), b = lerp(tail, head, (i + 1) / 10); c.lineWidth = w * (i + 1) / 10; c.beginPath(); c.ellipse(p.x, p.y, rx, ry, 0, Math.min(a, b), Math.max(a, b)); c.stroke(); }
    c.restore(); } }); }
// a thick tapered orange-yellow speed spike shooting out of the top of the cloud
function tmStreak(cx, cy, R) { const an = rnd(-Math.PI * .85, -Math.PI * .15), x0 = cx + Math.cos(an) * R * 1.05, y0 = cy - Math.sin(-an) * R * .8, L = rnd(170, 320), w = rnd(9, 16), life = 260;
  tmFx({ x: x0, y: y0, life, comp: "source-over", draw: (c, p, u) => { const h = EASE.outCubic(u), t0 = Math.max(0, h - .55), al = u < .7 ? 1 : 1 - (u - .7) / .3;
    const ax = p.x + Math.cos(an) * L * t0, ay = p.y + Math.sin(an) * L * t0, bx = p.x + Math.cos(an) * L * h, by = p.y + Math.sin(an) * L * h, nx = -Math.sin(an) * w, ny = Math.cos(an) * w;
    c.save(); c.globalAlpha = al; const gr = c.createLinearGradient(ax, ay, bx, by); gr.addColorStop(0, "rgb(255,236,140)"); gr.addColorStop(1, `rgb(${TM_P3.streak})`); c.fillStyle = gr;
    c.beginPath(); c.moveTo(ax - nx, ay - ny); c.quadraticCurveTo(lerp(ax, bx, .5) - nx * .4, lerp(ay, by, .5) - ny * .4, bx, by); c.quadraticCurveTo(lerp(ax, bx, .5) + nx * .4, lerp(ay, by, .5) + ny * .4, ax + nx, ay + ny); c.closePath(); c.fill(); c.restore(); } }); }
// horizontal rush lines across the whole stage during the charge, streaming the way the party runs ("screen" layer, stage coords)
function tmRush(n, dir, ms) { const L = Array.from({ length: n }, () => ({ y: rnd(.04, .96) * H, x: rnd(0, 1), len: rnd(180, 520), w: rnd(1.5, 4.5), sp: rnd(2.2, 3.6) }));
  addP("screen", { x: 0, y: 0, life: ms, comp: "source-over", draw: (c, p, u) => { const env = Math.min(1, u * 5) * Math.min(1, (1 - u) * 4);
    c.save(); for (const l of L) { const x = ((l.x + dir * u * l.sp) % 1.4 + 1.4) % 1.4 * (W + l.len) - l.len; c.fillStyle = `rgba(255,255,255,${.6 * env * (.5 + l.w / 9)})`;
      c.beginPath(); c.moveTo(x, l.y); c.lineTo(x + l.len, l.y - l.w / 2); c.lineTo(x + l.len, l.y + l.w / 2); c.closePath(); c.fill(); } c.restore(); } }); }
// manga focus lines closing in on the brawl: thin white wedges from the screen edge toward the cloud, creeping inward (no flicker).
// "hit" layer, added after the cloud, so the engine draws them UNDER it (they converge on its edge)
function tmFocal(c0, S, n, ms) { const L = Array.from({ length: n }, (_, i) => ({ an: (i + rnd(-.35, .35)) / n * Math.PI * 2, w: rnd(.006, .016), ph: rnd(0, 1), sp: rnd(.9, 1.4) }));
  addP("hit", { x: c0.x, y: c0.y - (S.R || S.R0) * .35, life: ms, comp: "source-over", draw: (c, p, u) => { const env = Math.min(1, u * 6) * Math.min(1, (1 - u) * 5), R = (S.R || S.R0) * 1.25, far = 1500;
    c.save(); c.fillStyle = `rgba(255,255,255,${.55 * env})`; for (const l of L) { const k = (l.ph + p.t * .0012 * l.sp) % 1, r0 = R + (1 - k) * 160; c.beginPath();
      c.moveTo(p.x + Math.cos(l.an) * r0, p.y + Math.sin(l.an) * r0 * .7); c.lineTo(p.x + Math.cos(l.an - l.w) * far, p.y + Math.sin(l.an - l.w) * far * .7); c.lineTo(p.x + Math.cos(l.an + l.w) * far, p.y + Math.sin(l.an + l.w) * far * .7); c.fill(); } c.restore(); } }); }
// a body tumbling out of the cloud edge and back in (the battler's own art, a little dark, spinning)
function tmTumble(src, cx, cy, R, h, nat) { const an = rnd(-Math.PI * .9, -Math.PI * .1), x = cx + Math.cos(an) * R * .55, y = cy + Math.sin(an) * R * .45 + h * .5, dx = Math.cos(an) * R * .45, dy = Math.sin(an) * R * .35, life = rnd(300, 420), spin = rnd(140, 300) * (rnd(0, 1) < .5 ? -1 : 1);
  const g = sprite(src, $("factors"), { x, y, h, flip: (Math.cos(an) > 0 ? 1 : -1) * -(nat || -1), z: 4600, filter: "brightness(.5) saturate(.6)" }); g.el.style.transformOrigin = "50% 60%";
  tween(life, EASE.lin, (u) => { const k = Math.sin(u * Math.PI); g.set({ ox: dx * k, oy: dy * k, rot: spin * u, opacity: Math.min(1, k * 2.5) }); }).then(() => g.remove()).catch(() => g.remove()); }

def("tm_allout", { who: "keren", boss: "tam", foes: 1, name: "All-Out Attack", icon: "ic_all-out-attack", tag: "When you attack · 10 MP · + Accuracy per different attitude, or + 2 × the largest same-attitude group to damage",
  intro: "The seal snaps open and Keren's creatures burst out. Keren and her creatures charge the foe through rushing speed lines and vanish into a big billowing cartoon dust cloud. It boils and grows while yellow impact stars pop all over it, bodies tumble out of its edges and back in, speed streaks shoot out, white swirls sweep the floor and focus lines close in on it while the screen shakes. The cloud swells, the screen washes out to soft white, and when it clears the foe takes a heavy hit (white flash, impact burst, a short freeze, knockback, the number) and everyone hops home.",
  rules: "The ◆ beat is the white-out clearing: the foe takes the hit and the attack's number (with the All-Out bonus in) lands there. Only Keren and the creatures that join (the ones counted for the bonus) pile in. The white-out is the only full-screen moment ('White-out' toggle; Off = everything stays on the stage and the cloud pops apart instead). No words anywhere.",
  tune: [T("n", "Creatures that join", 3, 1, 4, 1), TO("splash", "White-out", ["On", "Off"], 0), tmOpenT(),
    T("charge", "Charge (ms)", 480, 250, 900, 10), T("lines", "Charge speed lines", 44, 0, 80, 1), T("zoom", "Camera push (x)", 1.3, 1, 1.8, .05),
    T("brawl", "Dust-cloud brawl (ms)", 2000, 1000, 3500, 50), T("size", "Cloud size at start (px)", 95, 50, 180, 5), T("grow", "Cloud growth (x)", 2.8, 1.2, 4.5, .1), T("puffs", "Puffs", 26, 10, 50, 1),
    T("shade", "Shading strength (0-1)", 1, 0, 1, .05), T("op", "Cloud opacity (0-1)", .84, .4, 1, .02), T("stars", "Impact stars", 12, 4, 24, 1), T("pokes", "Bodies tumbling out", 6, 0, 14, 1),
    T("streaks", "Speed streaks", 10, 0, 24, 1), T("swirl", "Floor swirls", 8, 0, 14, 1), T("focal", "Focus lines on the brawl", 28, 0, 60, 1), T("bshake", "Brawl shake (px)", 3, 0, 10, .5), T("white", "White-out (ms)", 420, 200, 900, 10), T("whiteK", "White-out strength (0-1)", .92, .4, 1, .02),
    T("stop", "Hitstop (ms)", 90, 0, 220, 10), T("kb", "Knockback (px)", 34, 0, 90, 2), T("dmg", "Damage shown (page)", 46, 1, 199, 1), T("hold", "Hold after (ms)", 400, 100, 1200, 20), tmTPE()],
  beats: [
    { name: "The call", note: "the seal snaps open; one creature phantom per joining creature bursts out beside Keren", run: async (C) => { const a = TM(), t = tmFoe(); tmReset(a, t); await tmOpen(C, { snd: "Switch2" });
      C.ph = []; const arts = [tmArt("a"), tmArt("b"), tmArt("fused"), tmArt("b")];
      for (let i = 0; i < tv(C, "n"); i++) { const att = TM_ATT[i % 4], x = OX(a) - face(a) * (60 + 55 * i) * a.s, y = OY(a) + (i % 2 ? -70 : 60) * a.s, dir = tmDir(x, OX(t), face(a));
        const ph = tmPhantom(arts[i], x, y, { rgb: att.rgb, op: 0, dir, scale: .8 }); ph.att = att; ph.set({ sy: .1 }); C.ph.push(ph);
        homing("hit", tmSealPt(a), { x, y: y - ph.h * .4 }, att.rgb, { ms: 220, arc: 40, r: 4 * a.s }); tween(200, EASE.outBack, (u) => ph.set({ sy: Math.max(.1, u), opacity: .85 * Math.min(1, u * 2) })).catch(() => {}); }
      sfx("Up4", .25); await wait(240); } },
    { name: "Charge", note: "Keren and her creatures run at the foe (DashA) under a low camera push; the dust cloud blooms as they reach it and swallows them", run: async (C) => { const a = TM(), t = tmFoe(), ms = tv(C, "charge"), all = [a, ...C.ph];
      sfx("DashA", .4); sfx("DashA", .3, 1.15); if (tv(C, "lines") > 0) tmRush(tv(C, "lines"), Math.sign(OX(t) - OX(a)) || -1, ms * 1.25); FCAM.to({ x: lerp(OX(t), OX(a), .3), y: OY(t) - hgt(t) * .3, z: tv(C, "zoom") }, ms + 200, EASE.sine).catch(() => {});
      all.forEach((o, i) => { const tx = OX(t) + face(t) * rnd(10, 60) * t.s, ty = OY(t) + (i % 2 ? -1 : 1) * rnd(6, 26) * t.s;
        (async () => { await wait(i * 50); let on = true; (async () => { while (on && !FAST) { if (o.art) tmGone(tmPhantom(o.art, o.x, o.y, { rgb: o.att.rgb, op: .3, z: o.z - 1, dir: tmDir(o.x, OX(t), -1), scale: .8 }), 180); else afterimage(o, { opacity: .35, ms: 220 }); await wait(55); } })().catch(() => {});
          if (o.art) await o.move(tx, ty, ms, EASE.in, 8); else await moveActor(o, tx, ty, ms, EASE.in, { hop: 10 * o.s }); on = false; })().catch(() => {}); });
      await wait(ms * .6);
      C.S = { R0: tv(C, "size") * t.s, R1: tv(C, "size") * tv(C, "grow") * t.s, grow: tv(C, "brawl") * .8, n: tv(C, "puffs"), shade: tv(C, "shade"), op: tv(C, "op"), swell: 0 }; C.c0 = { x: OX(t), y: OY(t) - 8 * t.s };
      tmDustCloud(C.c0.x, C.c0.y, C.S); sfx("SE_BTL_HitBlowM", .45); sfx("Wind2", .3); shake(4, 160).catch(() => {});
      await wait(ms * .4 + all.length * 50 + 60); C.hidden = [...all, t]; for (const o of C.hidden) { if (o.art) o.set({ opacity: 0 }); else o.el.style.opacity = 0; } } },
    { name: "Dust-cloud brawl", note: "the cloud boils and grows; yellow impact stars pop in rhythm, bodies tumble out of it and back, speed streaks shoot out, white swirls sweep the floor", run: async (C) => { const t = tmFoe(), L = tv(C, "brawl"), c0 = C.c0, S = C.S;
      const who = C.hidden.map((o) => ({ src: o.art ? o.art.src : (TF_PAGE ? o.src : null), h: (o.art ? o.h : hgt(o)) * .85, nat: o.art ? o.art.nat : tmNat(o) })).filter((q) => q.src);
      const nS = tv(C, "stars"), nP = tv(C, "pokes"), nT = tv(C, "streaks"), nW = tv(C, "swirl");
      if (tv(C, "focal") > 0) tmFocal(c0, S, tv(C, "focal"), L + tv(C, "white") * .6); if (tv(C, "bshake") > 0) shake(tv(C, "bshake"), L).catch(() => {});
      (async () => { for (let i = 0; i < nP; i++) { await wait(L / (nP + 1)); const q = who[i % who.length]; if (q) tmTumble(q.src, c0.x, c0.y, S.R || S.R0, q.h, q.nat); } })().catch(() => {});
      (async () => { for (let i = 0; i < nT; i++) { tmStreak(c0.x, c0.y, S.R || S.R0); await wait(L / nT); } })().catch(() => {});
      (async () => { for (let i = 0; i < nW; i++) { tmSwirl(c0.x, OY(t) + 4 * t.s, S.R || S.R0, rnd(600, 900)); await wait(L / nW); } })().catch(() => {});
      for (let i = 0; i < nS; i++) { const R = S.R || S.R0, an = rnd(-Math.PI, 0), d = rnd(.15, .8) * R; tmBang(c0.x + Math.cos(an) * d * 1.2, c0.y + Math.sin(an) * d * .9, rnd(30, 50) * t.s);
        sfx(i % 3 === 1 ? "wslash" : i % 3 === 2 ? "wblowm" : "SE_BTL_HitBlowM", .3, rnd(.9, 1.15)); await wait(L / nS); } } },
    { name: "White-out", note: "the cloud swells and the screen washes out to soft white (toggle; Off = the cloud pops apart)", run: async (C) => { const a = TM(), t = tmFoe(), ms = tv(C, "white"), S = C.S;
      const back = () => { // everyone pops out of the cloud around the foe (seen when it clears)
        for (const o of C.hidden) { if (o === t) { o.el.style.opacity = 1; continue; } const sd = Math.sign(OX(a) - OX(t)) || 1, x = OX(t) + sd * rnd(150, 230) * t.s, y = OY(t) + rnd(-45, 45) * t.s; if (o.art) o.set({ x, y, opacity: .85 }); else { teleport(o, x, y); o.el.style.opacity = 1; } } };
      if (tv(C, "splash") === 1) { sfx("SE_manto", .35); tween(240, EASE.out, (u) => S.swell = .25 * u).catch(() => {}); await wait(200); S.popAt = S.ms; back(); await wait(120); return; }
      sfx("Flash2", .3); sfx("Wind2", .3, .8); const K = tv(C, "whiteK"), IN = ms * .6;
      tween(IN, EASE.in, (u) => S.swell = .6 * u).catch(() => {});
      tmScr(ms + 360, (c, u, tt) => { const al = tt < IN ? EASE.in(tt / IN) * K : K * (1 - EASE.out(Math.min(1, (tt - IN) / (ms + 360 - IN)))); c.fillStyle = `rgba(250,247,238,${al})`; c.fillRect(0, 0, W, H); });
      await wait(IN); S.off = true; back(); await wait(ms - IN); } },
    { name: "The hit lands", gate: true, note: "it clears: the foe takes the hit, the number lands; Keren and the creatures hop home", run: async (C) => { const a = TM(), t = tmFoe(), c0 = center(t);
      markGate(); sfx("SE_BTL_HitBlowM", .6); sfx("SE_BTL_HitBlowS", .4, .85); const sd = Math.sign(OX(t) - OX(a)) || -1, dx0 = t.dx;
      flashActor(t, "#fff", 420).catch(() => {}); flash("#fff", .28, 20, 140).catch(() => {}); clip("001_hit_physical", c0, { scale: t.s * 1.5 });
      bloom(c0, 95 * t.s, "255,236,170", 380); impactRays(c0, 16, 26 * t.s, 230 * t.s, 320, "255,246,210"); tmBang(c0.x - sd * 30 * t.s, c0.y - 34 * t.s, 30 * t.s, 300);
      await hitstop(tv(C, "stop"));
      hitReact(t, "strong"); shake(8, 300).catch(() => {}); gameNum(t, tv(C, "dmg"), { crit: false });
      slide(t, dx0 + sd * tv(C, "kb") * t.s, 110, t.dy, EASE.out).then(() => slide(t, dx0, 320, t.dy, EASE.sine)).catch(() => {});
      await wait(460); sfx("jump1", .3);
      await Promise.all([FCAM.to({ x: W / 2, y: H / 2, z: 1, r: 0 }, 520, EASE.sine), goHome(a, 520, { hop: 16 }),
        ...C.ph.map((ph) => tween(420, EASE.in, (u) => ph.set({ x: lerp(ph.x, tmSealPt(a).x, u * .5), y: lerp(ph.y, OY(a), u * .5), sy: .8 * (1 - u * .9), opacity: .85 * (1 - u) })).then(() => ph.remove()))]);
      tmSeal(a, 300, { open: .5 }); sfx("Switch1", .2); await wait(tv(C, "hold")); } },
  ] });

// ───────── 5. Hybridization: the fusion on the Party Menu class page (field, after a rest) — r2: the creatures' own sprites, no cards
// page: drawn on the screen layer over a dimmed stage. Game: TF_GAME.host = the class page's fusion panel element, the panel's own size.
function tmFuseHost() { return (!TF_PAGE && TF_GAME && TF_GAME.host) || $("screen"); }
function tmEl(parent, css) { const d = document.createElement("div"); Object.assign(d.style, { position: "absolute", pointerEvents: "none" }, css); parent.appendChild(d); return d; }
// a creature's sprite standing on the panel floor (feet at x,y), facing dir (-1 left / +1 right), with its attitude rim
function tmFuseSpr(root, art, x, y, h, dir, rgb) { const sp = sprite(art.src, root, { x, y, h, flip: dir * (art.nat || -1), z: 3, filter: `drop-shadow(0 0 2px rgba(${rgb},1)) drop-shadow(0 0 10px rgba(${rgb},.7))` });
  sp.el.style.position = "absolute"; sp.el.style.transformOrigin = "50% 100%"; sp.art = art; sp.rgb = rgb; return sp; }
// the panel's own particle canvas (DOM host, so it works inside the class page too)
function tmFuseCanvas(C, root, Wd, Hd) { const cv = document.createElement("canvas"); cv.width = Wd; cv.height = Hd; Object.assign(cv.style, { position: "absolute", left: "0", top: "0", zIndex: 5, pointerEvents: "none" }); root.appendChild(cv); C.els.push(cv);
  const c = cv.getContext("2d"), P = []; C.P = P; let on = true; C.stopP = () => { on = false; };
  (async () => { let last = 0; while (on && !FAST) { await wait(16); const now = (C.clk = (C.clk || 0) + 16); void last; c.clearRect(0, 0, Wd, Hd); c.globalCompositeOperation = "lighter";
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.t += 16; if (p.t >= p.life) { P.splice(i, 1); continue; } p.draw(c, p, p.t / p.life); } last = now; } })().catch(() => {});
}
// a brass mote pulled from a body toward the centre
function tmFuseMote(C, from, to, rgb, ms) { const sz = rnd(2.5, 5), x0 = from.x + rnd(-30, 30), y0 = from.y + rnd(-50, 40), del = rnd(0, ms * .3);
  C.P.push({ t: 0, life: ms, draw: (c, p, u) => { const v = Math.max(0, (u * ms - del) / (ms - del)); if (v <= 0) return; const e = EASE.inCubic(v), x = lerp(x0, to.x, e), y = lerp(y0, to.y, e), al = Math.sin(v * Math.PI);
    glow(c, x, y, sz * 3, rgb, .6 * al); c.fillStyle = `rgba(${TM_WHITE},${al})`; c.fillRect(x - sz / 2, y - sz / 2, sz, sz); } }); }

def("tm_fuse", { who: "keren", boss: "tam", foes: 0, name: "Hybridization · fusion (class page)", icon: "ic_hybridization", tag: "When you rest · combine two recruited creatures into one (one parent's attitude + affinities, up to two of their attacks)",
  intro: "On the Party Menu's Tamer page: the two chosen creatures rise out of the brass fusion ring, facing each other in their own sprites. The ring pulls them in: they slide toward the middle, circling, glowing brighter and whiter, until they meet in one white flash. The new creature stands up out of the light in its own colours, with a jelly settle, and an empty name field opens under it for the player to name it.",
  rules: "UI animation, not a battle move (the page shows it over a dimmed stage; the game plays it inside the class page panel). The ◆ beat is the new creature standing in the ring. Its rim colour comes from the parent picked for attitude.",
  tune: [TO("att", "Parent A attitude", TM_ATT_OPTS, 1), TO("attB", "Parent B attitude", TM_ATT_OPTS, 0), TO("pick", "Attitude kept", ["Parent A", "Parent B"], 0),
    T("rise", "Parents rise (ms)", 460, 200, 900, 10), T("gap", "Parents apart (px)", 170, 100, 300, 5), T("pull", "Pulled together (ms)", 1200, 600, 2400, 20), T("turns", "Circle turns", 1, 0, 3, .5),
    T("white", "Whiten to light (0-1)", .9, .3, 1, .05), T("motes", "Motes pulled in", 26, 0, 60, 2), T("born", "New creature stands (ms)", 560, 250, 1100, 10),
    T("size", "Creature size (%)", 100, 60, 150, 5), T("hold", "Hold after (ms)", 900, 300, 2000, 20)],
  beats: [
    { name: "Two creatures", note: "the fusion ring fades in on the panel; the two parents rise out of it, facing each other", run: async (C) => { const host = tmFuseHost(), Wd = TF_PAGE ? W : host.clientWidth, Hd = TF_PAGE ? H : host.clientHeight, k = tv(C, "size") / 100;
      C.cx = Wd / 2; C.fy = Hd * .66; C.h = 190 * k; C.els = [];
      if (TF_PAGE) { const bg = tmEl(host, { left: "0px", top: "0px", width: Wd + "px", height: Hd + "px", background: "rgba(8,6,14,0)", zIndex: 40 }); C.els.push(bg); tween(260, EASE.sine, (u) => bg.style.background = `rgba(8,6,14,${.74 * u})`).catch(() => {}); C.root = tmEl(host, { left: "0px", top: "0px", width: Wd + "px", height: Hd + "px", zIndex: 41 }); C.els.push(C.root); }
      else C.root = host;
      // the floor ring: a flat brass ellipse with the four attitude marks, under the creatures' feet
      const R = 230 * k, ringEl = tmEl(C.root, { left: (C.cx - R) + "px", top: (C.fy - R * .3) + "px", width: 2 * R + "px", height: R * .6 + "px", borderRadius: "50%", border: `3px solid rgba(${TM_BRASS},.9)`,
        boxShadow: `0 0 22px rgba(${TM_LIGHT},.35), inset 0 0 30px rgba(${TM_LIGHT},.18)`, opacity: 0, zIndex: 1 }); C.ring = ringEl; C.els.push(ringEl);
      for (let i = 0; i < 4; i++) { const an = -Math.PI / 4 + i * Math.PI / 2; tmEl(ringEl, { left: (R - 5 + Math.cos(an) * (R - 2)) + "px", top: (R * .3 - 5 + Math.sin(an) * (R * .3 - 2)) + "px", width: "10px", height: "10px", transform: "rotate(45deg)", background: `rgb(${TM_ATT[i].rgb})` }); }
      tween(260, EASE.sine, (u) => ringEl.style.opacity = u).catch(() => {}); tmFuseCanvas(C, C.root, Wd, Hd);
      const g = tv(C, "gap") * k, A = TM_ATT[tv(C, "att")], B = TM_ATT[tv(C, "attB")];
      C.A = tmFuseSpr(C.root, tmArt("a"), C.cx - g, C.fy, C.h, 1, A.rgb); C.B = tmFuseSpr(C.root, tmArt("b"), C.cx + g, C.fy, C.h, -1, B.rgb); C.els.push(C.A.el, C.B.el);
      C.A.set({ sy: .05, opacity: 0 }); C.B.set({ sy: .05, opacity: 0 }); sfx("Up1", .28); await wait(140);
      for (const [sp, rgb] of [[C.A, A.rgb], [C.B, B.rgb]]) for (let i = 0; i < 10; i++) tmFuseMote(C, { x: sp.x, y: C.fy + 10 }, { x: sp.x + rnd(-14, 14), y: C.fy - C.h * rnd(.2, .9) }, rgb, 500);
      await tween(tv(C, "rise"), EASE.outBack, (u) => { for (const sp of [C.A, C.B]) sp.set({ sy: Math.max(.05, u), opacity: Math.min(1, u * 2) }); }); sfx("BattleCursor_2", .26, 1.1); await wait(160); } },
    { name: "Pulled together", note: "the ring pulls them in: they slide toward the middle, circling, whitening, motes streaming off them; they meet in a white flash", run: async (C) => { const k = tv(C, "size") / 100, g = tv(C, "gap") * k, L = tv(C, "pull"), turns = tv(C, "turns"), wh = tv(C, "white");
      sfx("Magic3", .25); sfx("Absorb1", .2);
      const mid = { x: C.cx, y: C.fy - C.h * .5 }, n = tv(C, "motes");
      (async () => { for (let i = 0; i < n; i++) { const sp = i % 2 ? C.B : C.A; tmFuseMote(C, { x: sp.x, y: sp.y - sp.h * .5 }, mid, sp.rgb, 520); await wait(L / Math.max(1, n)); } })().catch(() => {});
      await tween(L, EASE.in, (u) => { const an = Math.PI + u * turns * Math.PI * 2, r = g * (1 - EASE.inCubic(u)), sq = .28;
        for (const [sp, s0] of [[C.A, 1], [C.B, -1]]) { const dx = s0 * Math.cos(an) * r, dy = s0 * Math.sin(an) * r * sq;
          const nx = C.cx + dx, ny = C.fy + dy, dir = Math.sign(C.cx - nx) || s0;   // always face the middle (each other)
          sp.set({ x: nx, y: ny, z: ny > C.fy ? 4 : 3, flip: dir * (sp.art.nat || -1), sx: 1 - .15 * u, sy: 1 - .15 * u });
          sp.m.style.filter = `drop-shadow(0 0 ${2 + 8 * u}px rgba(${sp.rgb},1)) drop-shadow(0 0 ${10 + 20 * u}px rgba(${sp.rgb},.8)) brightness(${1 + 2.6 * wh * u}) saturate(${1 - wh * u})`; }
        if (u > .55 && !FAST) shake(1.5 * (u - .55), 16).catch(() => {});
        C.ring.style.boxShadow = `0 0 ${22 + 40 * u}px rgba(${TM_LIGHT},${.35 + .45 * u}), inset 0 0 ${30 + 30 * u}px rgba(${TM_LIGHT},${.18 + .35 * u})`; });
      const fl = tmEl(C.root, { left: "0px", top: "0px", width: "100%", height: "100%", background: "#fff", opacity: 0, zIndex: 9 }); C.els.push(fl); sfx("Flash2", .32);
      C.P.push({ t: 0, life: 520, draw: (c, p, u) => { glow(c, mid.x, mid.y, 60 + 260 * EASE.outCubic(u), TM_LIGHT, .9 * (1 - u)); } });
      await tween(70, EASE.out, (u) => fl.style.opacity = .92 * u); C.A.remove(); C.B.remove();
      tween(340, EASE.sine, (u) => fl.style.opacity = .92 * (1 - u)).then(() => fl.remove()).catch(() => {}); await wait(160); } },
    { name: "The new creature", gate: true, note: "the fused creature stands up out of the light in its own colours (jelly settle); the empty name field opens", run: async (C) => { const k = tv(C, "size") / 100, att = TM_ATT[tv(C, "pick") === 0 ? tv(C, "att") : tv(C, "attB")], L = tv(C, "born");
      const N = tmFuseSpr(C.root, tmArt("fused"), C.cx, C.fy, C.h * 1.1, -1, att.rgb); C.els.push(N.el); N.set({ sy: .1 });
      N.m.style.filter = "brightness(3.5) saturate(0)"; sfx("Raise1", .3);
      await tween(L * .45, EASE.outCubic, (u) => N.set({ sy: Math.max(.1, u * 1.08) })); markGate(); sfx("Success_4", .35);
      for (let i = 0; i < 14; i++) { const an = rnd(0, Math.PI * 2), d = rnd(60, 160) * k; C.P.push({ t: 0, life: 700, draw: (c, p, u) => { const e = EASE.outCubic(u), x = C.cx + Math.cos(an) * d * e, y = C.fy - C.h * .5 + Math.sin(an) * d * e * .6, al = 1 - u; glow(c, x, y, 8, att.rgb, .8 * al); c.fillStyle = `rgba(${TM_WHITE},${al})`; c.fillRect(x - 2, y - 2, 4, 4); } }); }
      tween(L, EASE.lin, (u) => { const j = Math.exp(-u * 6) * Math.sin(u * 26) * .12; N.set({ sx: 1 + j, sy: 1.08 * (1 - u) + 1 * u - j });
        N.m.style.filter = `brightness(${1 + 2.5 * (1 - EASE.outCubic(Math.min(1, u * 1.6)))}) saturate(${Math.min(1, u * 1.6)}) drop-shadow(0 0 2px rgba(${att.rgb},1)) drop-shadow(0 0 10px rgba(${att.rgb},.7))`; }).catch(() => {});
      const ry = C.fy + 26 * k, nf = tmEl(C.root, { left: C.cx + "px", top: ry + "px", width: "0px", height: "26px", border: `2px solid rgb(${TM_BRASS})`, borderRadius: "5px", background: "rgba(20,16,24,.92)", transform: "translateX(-50%)", zIndex: 6, overflow: "hidden" }); C.els.push(nf);
      tmEl(nf, { left: "8px", top: "5px", width: "2px", height: "14px", background: `rgb(${TM_BONE})` });
      await wait(L * .55); sfx("BattleCursor_2", .2); await tween(260, EASE.outBack, (u) => nf.style.width = (170 * k * u) + "px"); await wait(tv(C, "hold"));
      if (C.stopP) C.stopP(); if (TF_PAGE) { for (const e of C.els) e.remove(); } } },
  ] });

// ───────── 6. Interceptor: a creature's phantom takes a hit for an ally
def("tm_intercept", { who: "keren", boss: "tam", foes: 1, side: "ally", name: "Interceptor", icon: "ic_interceptor", tag: "Another creature would take damage · use a recruited creature: − SL × 4 damage (× 2 if it resists) · that creature is spent for the scene",
  intro: "As the foe's blow comes down on an ally, Keren's seal snaps open and the creature's phantom streaks across the field to stand in front of the ally. The hit lands on it with a ripple of brass light (a bigger double ripple when it resists the element); the ally takes what is left. Then the phantom greys out and drifts back to the seal as a dim mote: spent until the scene ends.",
  rules: "The ◆ beat is the blocked hit: the ally's (reduced) number lands there. The grey mote back into a dimmed seal is the 'spent' cue (the drawer greys the card too).",
  tune: [TO("x2", "Creature resists the element", ["No (− SL × 4)", "Yes (doubled)"], 0), TO("att", "Attitude (rim light)", TM_ATT_OPTS, 0), tmOpenT(),
    T("dash", "Streak across (ms)", 300, 150, 600, 10), T("rip", "Ripple size (%)", 100, 50, 180, 5), T("dmg", "Damage left (page)", 9, 0, 99, 1), T("drift", "Mote drifts back (ms)", 700, 300, 1400, 20), T("hold", "Hold after (ms)", 300, 100, 900, 20), tmTPE()],
  beats: [
    ...ccSI("the foe winds up at Zarg", async (C) => { const t = tmAttacker(); tmReset(TM(), t, tmAlly()); sfx("Stare", .25); await lean(t, -10, 260); }),
    { name: "Seal snaps", note: "a sharp click, the seal opens; the phantom is out", run: async (C) => { const a = TM(), att = tmAtt(C); await tmOpen(C, { snd: "Switch2" });
      const p = tmSealPt(a); C.ph = tmPhantom(tmArt("a"), p.x, OY(a) - 10 * a.s, { rgb: att.rgb, op: 0, z: Math.round(OY(a)) + 1 }); C.ph.set({ sy: .5 }); tween(140, EASE.out, (u) => C.ph.set({ sy: .5 + .5 * u, opacity: .72 * u })).catch(() => {}); await wait(140); } },
    { name: "Streak", note: "the phantom streaks (DashA) in front of the ally", run: async (C) => { const al = tmAlly(), t = tmAttacker(), ph = C.ph, f = { x: OX(al) - (OX(al) - OX(t) > 0 ? 1 : -1) * 70 * al.s, y: OY(al) + 6 };
      sfx("DashA", .4); let on = true; (async () => { while (on) { const g = tmPhantom(ph.art, ph.x, ph.y, { rgb: tmAtt(C).rgb, op: .3, z: ph.z - 1 }); tmGone(g, 200); await wait(40); } })().catch(() => {});
      await ph.move(f.x, f.y, tv(C, "dash"), EASE.out); on = false; ph.set({ z: Math.round(f.y) + 2 }); dustBurst({ x: f.x, y: f.y }, { n: 6, s: al.s * .7 }); await wait(60); } },
    { name: "Takes the hit", gate: true, note: "the blow lands on the phantom: a shield ripple (bigger, doubled, if it resists); the ally takes the rest", run: async (C) => { const al = tmAlly(), t = tmAttacker(), ph = C.ph, x2 = tv(C, "x2") === 1, k = tv(C, "rip") / 100 * (x2 ? 1.35 : 1), att = tmAtt(C);
      lean(t, 12, 90).then(() => lean(t, 0, 260)).catch(() => {}); sfx("wslash", .4); const mid = { x: ph.x, y: ph.y - ph.h * .5 };
      markGate(); sfx("SE_GUARDC", .45); if (x2) sfx("Shield1", .35); clip("006_slash_physical", mid, { scale: al.s * .9 }); shake(3, 160);
      for (let i = 0; i < (x2 ? 2 : 1); i++) (async () => { await wait(i * 130); addP("hit", { x: mid.x, y: mid.y, life: 520, draw: (c, p, u) => { const R = (30 + 90 * EASE.outCubic(u)) * al.s * k, a2 = 1 - u;
        c.strokeStyle = `rgba(${TM_LIGHT},${.95 * a2})`; c.lineWidth = 5 * (1 - u * .6); c.beginPath(); c.ellipse(p.x + (OX(t) < OX(al) ? -1 : 1) * 14, p.y, R * .36, R, 0, 0, Math.PI * 2); c.stroke();
        c.strokeStyle = `rgba(${att.rgb},${.7 * a2})`; c.lineWidth = 2; c.beginPath(); c.ellipse(p.x + (OX(t) < OX(al) ? -1 : 1) * 14, p.y, R * .3, R * .84, 0, 0, Math.PI * 2); c.stroke(); glow(c, p.x, p.y, R * .5, TM_LIGHT, .3 * a2); } }); })().catch(() => {});
      const h = bbFx("bb_shield", { x: ph.x, y: ph.y }, al, .9 * k, { rate: 1.3 }); tfStopAfter(h, 420, 160);
      await tween(90, EASE.out, (u) => ph.set({ ox: (OX(t) < OX(al) ? 1 : -1) * 10 * u })); tween(200, EASE.out, (u) => ph.set({ ox: (OX(t) < OX(al) ? 1 : -1) * 10 * (1 - u) })).catch(() => {});
      if (tv(C, "dmg") > 0) { hitReact(al, "light"); gameNum(al, tv(C, "dmg")); } await wait(320); } },
    { name: "Spent", note: "the phantom greys out and drifts back to a dimmed seal as one dim mote", run: async (C) => { const a = TM(), ph = C.ph, D = tv(C, "drift");
      sfx("down1", .22); ph.m.style.filter = "grayscale(1) brightness(.6) drop-shadow(0 0 4px rgba(150,150,160,.8))"; await wait(240);
      const from = { x: ph.x, y: ph.y - ph.h * .5 }; tween(300, EASE.in, (u) => ph.set({ sy: 1 - u * .9, opacity: .72 * (1 - u) })).then(() => ph.remove()).catch(() => ph.remove());
      addP("hit", { x: 0, y: 0, life: D, draw: (c, p, u) => { const q = tmSealPt(a), e = EASE.sine(u), x = lerp(from.x, q.x, e), y = lerp(from.y, q.y, e) - Math.sin(u * Math.PI) * 50; glow(c, x, y, 12 * a.s, TM_GREY, .6); glow(c, x, y, 4 * a.s, "210,210,220", .9); } });
      await wait(D); sfx("Switch1", .18, .8); tmSeal(a, 600, { dim: true }); await wait(tv(C, "hold")); } },
  ] });

// ───────── 7. Rapid Hybridization: a fusion in battle, worn as a second skin
def("tm_rapidfuse", { who: "keren", boss: "tam", foes: 1, name: "Rapid Hybridization", icon: "ic_rapid-hybridization", tag: "Heroic · 1 Fabula Point · when you would take damage, or as an action · fuse two creatures; your affinities match the new one",
  intro: "Two creature phantoms leap out of the seal and circle Keren, faster and closer, until they collide in a white burst into one new silhouette. It settles over her own sprite like a second skin, then sinks in, and a ring in the colour of the new creature's resisted element wraps her.",
  rules: "The ◆ beat is the ring: the new affinities are on. As a reaction it plays before the incoming hit resolves (the stand-in hit after it lands against the new affinities).",
  tune: [TO("door", "When", ["On your turn (action)", "Reaction: a hit is coming"], 0), TO("att", "Creature A attitude", TM_ATT_OPTS, 1), TO("attB", "Creature B attitude", TM_ATT_OPTS, 0), TO("rs", "New creature resists", TM_EL, 2), tmOpenT(),
    T("orbit", "Orbit (ms)", 900, 400, 1800, 20), T("turns", "Orbit turns", 2, 1, 4, 1), T("skin", "Second skin hold (ms)", 420, 150, 1000, 10), T("wrap", "Affinity ring (ms)", 760, 400, 1400, 20), T("hold", "Hold after (ms)", 400, 150, 1000, 20), tmTPE()],
  beats: [
    ...ccSI("the Fabula Point is spent (reaction: the foe winds up)", async (C) => { const a = TM(), t = tmFoe(); tmReset(a, t); sfx("Fabula_Point", .35); if (tv(C, "door") === 1) { sfx("Stare", .22); lean(t, -10, 260).catch(() => {}); } await wait(320); }),
    { name: "Seal opens", note: "the class opener", run: async (C) => { tmReset(TM()); await tmOpen(C); } },
    { name: "Two orbit", note: "two phantoms leap out and circle her, faster and closer", run: async (C) => { const a = TM(), A = TM_ATT[tv(C, "att")], B = TM_ATT[tv(C, "attB")], c0 = tmChest(a), L = tv(C, "orbit"), turns = tv(C, "turns");
      C.pa = tmPhantom(tmArt("a"), OX(a), OY(a), { rgb: A.rgb, op: 0, scale: .62 }); C.pb = tmPhantom(tmArt("b"), OX(a), OY(a), { rgb: B.rgb, op: 0, scale: .62 }); sfx("Up1", .26); sfx("Magic3", .22);
      tmBits(tmSealPt(a), nP(C, 12), { rgb: TM_LIGHT, ms: 500, s: a.s, spread: 10, up: 60 });
      await tween(L, EASE.in, (u) => { const an = u * turns * Math.PI * 2, r = 92 * a.s * (1 - EASE.inCubic(u) * .85), op = .72 * Math.min(1, u * 5), sc = 1 - u * .25;
        for (const [ph, ph0] of [[C.pa, 0], [C.pb, Math.PI]]) { const s = Math.sin(an + ph0); ph.set({ x: OX(a) + Math.cos(an + ph0) * r, y: OY(a) + s * r * .3 - 12 * a.s, opacity: op, sx: sc, sy: sc, z: Math.round(OY(a)) + (s > 0 ? 3 : -3) }); }
        if (Math.random() < .3 && !FAST) tmBits({ x: C.pa.x, y: C.pa.y - C.pa.h * .5 }, 1, { rgb: A.rgb, ms: 400, s: a.s, spread: 4, up: 20 }); });
      void c0; } },
    { name: "Collide", note: "they meet at her centre in a white burst: one new silhouette", run: async (C) => { const a = TM(), c0 = tmChest(a); sfx("Flash2", .3); sfx("Success_1", .25); flash("#fff", .35, 30, 200).catch(() => {});
      C.pa.remove(); C.pb.remove(); shards("hit", c0, TM_WHITE, nP(C, 12), .6); ring(c0, { rgb: TM_LIGHT, r0: 10, r1: 110, ms: 380, w: 4, s: a.s, layer: "hit", sy: .5 });
      C.sk = tmPhantom(tmArt("fused"), OX(a), OY(a), { rgb: TM_WHITE, op: .9, z: Math.round(OY(a)) + 4, rim: false });
      C.sk.set({ h: hgt(a) * 1.08 }); C.sk.m.style.filter = "brightness(3) saturate(0) drop-shadow(0 0 10px rgba(255,250,236,.9))"; await wait(140); } },
    { name: "Second skin", gate: true, note: "the silhouette settles over her like a second skin, sinks in; the new element's ring wraps her", run: async (C) => { const a = TM(), sk = C.sk, el = TM_EL[tv(C, "rs")], rgb = TM_EL_RGB[el];
      sk.m.style.filter = `brightness(1.4) drop-shadow(0 0 8px rgba(${rgb},.9))`; sk.el.style.mixBlendMode = "screen"; await tween(220, EASE.out, (u) => sk.set({ opacity: .9 - .35 * u })); await wait(tv(C, "skin"));
      tween(300, EASE.in, (u) => sk.set({ opacity: .55 * (1 - u), sx: 1 - .12 * u, sy: 1 - .12 * u })).then(() => sk.remove()).catch(() => sk.remove());
      markGate(); await tmAffinity(C, a, el); await wait(tv(C, "hold")); } },
    ...ccSI("reaction: the hit lands against the new affinities", async (C) => { if (tv(C, "door") !== 1) return; const a = TM(), t = tmFoe(), el = TM_EL[tv(C, "rs")]; await lean(t, 12, 90); lean(t, 0, 260).catch(() => {});
      clip(TM_EL_HIT[el], center(a), { scale: a.s * .9 }); hitReact(a, "light"); gameNum(a, 7, { element: el }); await wait(400); }),
  ] });

// ───────── 8. Unleash: a creature called through a Chimerism ritual
def("tm_unleash", { who: "keren", boss: "tam", foes: 1, name: "Unleash", icon: "ic_unleash", tag: "Chimerism ritual · summon a demon, elemental, monster or undead creature (GM-controlled) to your side until the scene ends",
  intro: "After the ritual completes, Keren's seal clicks open and a ground circle in its brass and attitude colours unfolds beside her. Square motes rise from it and the creature grows up out of the circle in its normal colours, first facing Keren, then turning to face the foes as the circle closes.",
  rules: "The ◆ beat is the creature fully risen: the game's real ally token appears there (summon system; GM-driven autopilot). No rim light: it's a real creature, not a phantom.",
  tune: [tmOpenT(), T("circle", "Circle opens (ms)", 520, 250, 1000, 10), T("rise", "Creature rises (ms)", 700, 300, 1400, 20), T("turn", "Turns to the foes (ms)", 260, 120, 600, 10), T("gap", "Distance from Keren (px)", 150, 80, 260, 5), T("hold", "Hold after (ms)", 800, 200, 1600, 20), tmTPE()],
  beats: [
    ...ccSI("the Chimerism ritual completes (the ritual system's own beat)", async (C) => { const a = TM(); tmReset(a); sfx("Magic1", .25); clip("052_powerup_2", feet(a), { scale: tokenScaleAt(OY(a)) * .9 }); await wait(520); }),
    { name: "Seal opens", note: "the class opener", run: async (C) => { await tmOpen(C); } },
    { name: "The circle", note: "a brass ground circle with the four attitude marks unfolds beside her; motes rise", run: async (C) => { const a = TM(), L = tv(C, "circle");
      C.at = { x: OX(a) + face(a) * tv(C, "gap") * a.s, y: OY(a) + 24 * a.s }; const s = tokenScaleAt(C.at.y), R = 74 * s; C.cOn = true; sfx("Teleport", .25); sfx("Magic2", .2);
      tmBits(tmSealPt(a), nP(C, 10), { to: C.at, rgb: TM_LIGHT, ms: L * .8, s: a.s });
      addP("field", { x: C.at.x, y: C.at.y, life: 60000, draw: (c, p, u) => { const ms = p.t, g = EASE.outBack(Math.min(1, ms / L)), cl = C.cEnd != null ? Math.max(0, 1 - (ms - C.cEnd) / 380) : 1; if (cl <= 0) { p.dead = true; return; }
        C.cMs = ms; const r = R * g * (C.cEnd != null ? .6 + .4 * cl : 1), al = Math.min(1, ms / 200) * cl, rot = ms / 1400;
        c.save(); c.translate(p.x, p.y); c.scale(1, .3); glow(c, 0, 0, r * 1.25, TM_LIGHT, .3 * al);
        c.strokeStyle = `rgba(${TM_BRASS},${al})`; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r * .72, 0, Math.PI * 2); c.stroke();
        for (let i = 0; i < 4; i++) { const an = rot + i * Math.PI / 2; c.strokeStyle = `rgba(${TM_ATT[i].rgb},${.95 * al})`; c.lineWidth = 6; c.beginPath(); c.arc(0, 0, r * .86, an - .32, an + .32); c.stroke(); }
        c.fillStyle = `rgba(${TM_BONE},${.8 * al})`; for (let i = 0; i < 16; i++) { const an = -rot * 1.5 + i * Math.PI / 8; c.fillRect(Math.cos(an) * r * .6 - 3, Math.sin(an) * r * .6 - 3, 6, 6); }
        c.restore(); } });
      const iv = (async () => { while (C.cOn && !FAST) { tmBits({ x: C.at.x, y: C.at.y - 4 }, 2, { rgb: TM_ATT[Math.floor(rnd(0, 4))].rgb, ms: 700, s, spread: 50, up: 90 }); await wait(90); } })(); void iv;
      await wait(L); } },
    { name: "It rises", gate: true, note: "the creature grows up out of the circle in its normal colours (game: the real ally token appears)", run: async (C) => { const a = TM(), art = tmArt("b");
      C.cr = tmPhantom(art, C.at.x, C.at.y, { op: 1, rim: false, dir: 1 }); C.cr.set({ sy: .02 }); sfx("Raise1", .35); sfx("Up4", .25);
      await tween(tv(C, "rise"), EASE.outBack, (u) => C.cr.set({ sy: Math.max(.02, u), sx: .8 + .2 * u })); markGate(); flash("#fff", .18, 30, 180).catch(() => {});
      ring(C.at, { rgb: TM_LIGHT, r0: 20, r1: 130, ms: 420, w: 4, s: tokenScaleAt(C.at.y), layer: "field" }); await wait(220); } },
    { name: "Faces the foes", note: "it turns from Keren to the enemies with a little hop; the circle closes", run: async (C) => { const cr = C.cr, f0 = cr.flip, T0 = tv(C, "turn");
      sfx("DashA", .18); await tween(T0, EASE.quad, (u) => cr.set({ sx: Math.cos(u * Math.PI), oy: -Math.sin(u * Math.PI) * 10 })); cr.set({ flip: -f0, sx: 1, oy: 0 }); C.cOn = false; C.cEnd = C.cMs;
      await wait(tv(C, "hold")); if (TF_PAGE) tmGone(cr, 260); await wait(260); } },
  ] });
