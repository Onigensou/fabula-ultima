// ═════════ Gourmet (Natural Fantasy Atlas) — action animations, mockup r1. Loads after core-martial head (WA, bbFx, foeList).
// Plan approved on the class tuning page r2 (2026-12-13): Serve, Strike, Knife and Fork, Made with Love, All You Can Eat,
// Specialty of the House. No floating text. The Kitchen's d12 and the HUD jar drop are UI motion (already in the Kitchen / gauge).
// Art: the game's own ingredient icons (Item Icon/Food/Ingredient) and food icons (Item Icon/Food/Genshin) as the dish;
// pixelfx (recoloured): gm_steam (fu/steam-vent), gm_heal (holy/heal, air green), gm_mp (holy/heal, ice blue),
// gm_buff (holy/blessing, light), gm_cure (holy/feather-burst, light), gm_splat (nature/acid-splash, fire = a sauce splat),
// gm_glint (melee/sword-slash, light), gm_sun (holy/sunburst, light), gm_bloom (nature/healing-bloom, light), dark_eruption (House: Dark).
// The skillet and the cloche are small drawn props (canvas), the hero light is pixelfx.
Object.assign(GROUPS, { gm: "Gourmet" });
const GM_GAME = typeof TARGETS !== "undefined" && typeof meRec === "function";
const GM_REC = GM_GAME ? meRec : (o) => o;
// the game's take (gourmet-cook.js animTake, the play_animation variant): { k, t: tastes, d: dish icon, f: [families], h: 1 = Dark, n }
const GM_GV = (() => { if (!GM_GAME) return null; try { const v = JSON.parse(moveVariant() || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; } })();
const GM_DEF_DISH = { bitter: "dish_greens", salty: "dish_stew", sour: "dish_pickle", sweet: "dish_crab", umami: "dish_stew" };
if (GM_GV && GM_GV.d) M.sprites.gm_dish = GM_GV.d;
const GM_TC = { bitter: "93,138,58", salty: "63,120,181", sour: "201,162,28", sweet: "210,99,140", umami: "176,96,44" };
const GM_GOLD = "255,214,120", GM_PINK = "255,120,170", GM_WHITE = "255,250,235";
const GM_DISHES = [["Grandma's Greens", "dish_greens", ["bitter", "sweet"]], ["Cream Stew", "dish_stew", ["salty", "sweet", "umami"]], ["Fire Pickle Stew", "dish_pickle", ["sour", "sweet", "sweet"]]];
const GM_FAM = ["Restore HP", "Restore MP", "Buff (Seasoned / Resist / attribute)", "Cure a status"];
// who eats: the game passes the cook's targets; the page uses the party line
const gmAllies = (n) => { if (GM_GAME) { const out = []; for (let i = 0; i < 8; i++) { const t = moveTarget(i); if (t && !out.includes(t)) out.push(t); } return out.length ? out.slice(0, n) : [WA()]; }
  return [ACT.zarg, ACT.hina, ACT.keren].slice(0, n); };
const gmFoe = () => (GM_GAME ? moveTarget(0) : ACT.orc) || WA();
const gmDish = (C) => GM_GV ? ["", GM_GV.d ? "gm_dish" : (GM_DEF_DISH[(GM_GV.t || [])[0]] || "dish_stew"), (GM_GV.t || []).slice(0, 4)] : (GM_DISHES[tv(C, "dish")] || GM_DISHES[0]);
// the effect families to cue: the game's cooked effects, else the page's slider
const gmFams = (C) => (GM_GV && Array.isArray(GM_GV.f) && GM_GV.f.length ? GM_GV.f : [tv(C, "fam")]);
const gmCueAll = (C, t, n = 0) => { for (const fm of gmFams(C)) gmCue(C, t, fm, n); };
// where the skillet sits: in front of the cook, at hand height
const gmPan = (a) => ({ x: OX(a) + face(a) * wid(a) * .62, y: OY(a) - (a.lift || 0) - hgt(a) * .42 });
const gmStopAfter = (h, at, fade = 200) => { (async () => { await wait(at); if (h && h.stop) h.stop(fade); })().catch(() => {}); };

// the skillet: a small drawn prop (iron pan + handle), alive while C.pan.on; tilts with C.pan.tilt
function gmSkillet(C, a) {
  const p0 = gmPan(a), s = a.s, f = face(a);
  C.pan = Object.assign(GM_REC({}), { on: true, tilt: 0, a: 0, heat: 0 });
  addP("hit", { x: p0.x, y: p0.y, life: 1e9, update: (p) => { if (!C.pan.on) p.dead = true; }, draw: (c, p) => { const P = C.pan; if (!P.on) { p.t = p.life; return; } if (P.a <= 0) return;
    c.save(); c.globalAlpha = P.a; c.translate(p.x, p.y); c.rotate(P.tilt * f); const R = 34 * s;
    if (P.heat > 0) glow(c, 0, 4 * s, R * 1.6, "255,140,60", .35 * P.heat);
    c.fillStyle = "#2b2622"; c.fillRect(f > 0 ? -R * 2.1 : R * 1.0, -3 * s, R * 1.1, 6 * s);   // handle (towards the cook)
    c.beginPath(); c.ellipse(0, 0, R, R * .34, 0, 0, Math.PI * 2); c.fillStyle = "#3a3430"; c.fill();
    c.beginPath(); c.ellipse(0, -2 * s, R * .84, R * .25, 0, 0, Math.PI * 2); c.fillStyle = "#1e1a17"; c.fill();
    c.strokeStyle = "rgba(255,255,255,.25)"; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, R, R * .34, 0, Math.PI * 1.05, Math.PI * 1.7); c.stroke();
    c.restore(); } });
  return tween(220, EASE.out, (t) => { C.pan.a = t; });
}
// ingredients drop into the pan: one game icon per taste, arcing in from above, each with a sizzle pop
async function gmIngredients(C, a, tastes, gap) {
  const P = gmPan(a), s = a.s;
  for (let i = 0; i < tastes.length; i++) { const tt = tastes[i], x0 = P.x + rnd(-150, 150) * s, y0 = P.y - hgt(a) * rnd(.9, 1.15), sz = 46 * s;
    const ic = sprite(M.sprites["ing_" + tt], $("factors"), { x: x0, y: y0, h: sz, z: 4400 });
    tween(tv(C, "fall"), EASE.inCubic, (u) => { ic.set({ x: lerp(x0, P.x + (i - (tastes.length - 1) / 2) * 12 * s, u), y: lerp(y0, P.y + sz * .25, u), rot: u * 300 * (i % 2 ? -1 : 1) }); })
      .then(() => { ic.remove(); sfx("jelly", .28); sfx("fire1", .14); C.pan.heat = 1; for (let k = 0; k < nP(C, 8); k++) addP("hit", { x: P.x, y: P.y - 4 * s, vx: rnd(-1.4, 1.4), vy: rnd(-2.6, -1), g: .08, life: rnd(260, 480), draw: (c, p, u) => glow(c, p.x, p.y, 5 * s, GM_TC[tt], 1 - u) }); }).catch(() => {});
    await wait(gap); }
  await wait(tv(C, "fall"));
}
// the toss: the pan flips its contents up in steam; the dish (the food icon) comes back down onto the pan
async function gmToss(C, a, dishKey, k = 1) {
  const P = gmPan(a), s = a.s, sz = 86 * s * tv(C, "dsize") / 100;
  sfx("wind4", .2);
  const st = bbFx("gm_steam", { x: P.x, y: P.y - 6 * s }, a, .9 * k); gmStopAfter(st, tv(C, "toss") + 500, 400);
  tween(160, EASE.out, (t) => { C.pan.tilt = -.35 * t; }).then(() => tween(220, EASE.sine, (t) => { C.pan.tilt = -.35 * (1 - t); })).catch(() => {});
  const d = sprite(M.sprites[dishKey], $("factors"), { x: P.x, y: P.y, h: sz, z: 4410, opacity: 0 });
  const up = hgt(a) * .75 * k;
  await tween(tv(C, "toss"), EASE.lin, (u) => { const arc = Math.sin(u * Math.PI); d.set({ y: P.y - arc * up, rot: u * 360, opacity: Math.min(1, u * 5), sx: 1 + .15 * arc, sy: 1 - .1 * arc }); });
  d.set({ y: P.y, rot: 0, sx: 1.18, sy: .82 }); sfx("jelly", .45); C.pan.heat = .5;
  tween(260, EASE.out, (t) => { d.set({ sx: lerp(1.18, 1, t), sy: lerp(.82, 1, t) }); }).catch(() => {});
  twinkles({ x: P.x, y: P.y - sz * .5 }, { n: nP(C, 6), r: sz * .6, rgb: GM_GOLD });
  return d;
}
// a dish flies to an eater (arc), hovers at the mouth, and is eaten (it shrinks in with a crumb pop)
async function gmFeed(C, d, t, ms) {
  const x0 = d.x, y0 = d.y, hx = OX(t), hy = OY(t) - (t.lift || 0) - hgt(t) * .72, lift = 90 * (t.s || 1);
  await tween(ms, EASE.sine, (u) => { d.set({ x: lerp(x0, hx, u), y: lerp(y0, hy, u) - Math.sin(u * Math.PI) * lift, rot: Math.sin(u * Math.PI) * 12 }); });
  squash(t, 1.08, .92, 160).catch(() => {});
  await tween(tv(C, "bite"), EASE.inCubic, (u) => { d.set({ sx: 1 - u, sy: 1 - u, opacity: 1 - u * .6 }); });
  d.remove(); sfx("item3", .35);
  for (let k = 0; k < nP(C, 7); k++) addP("hit", { x: hx, y: hy, vx: rnd(-1.6, 1.6), vy: rnd(-2.2, -.6), g: .1, life: rnd(300, 520), draw: (c, p, u) => glow(c, p.x, p.y, 4 * (t.s || 1), GM_GOLD, 1 - u) });
}
// the effect cue on an eater, by family (the game's universal beats + a pixelfx accent)
function gmCue(C, t, fam, n = 0) {
  if (fam === 0) { clip("041_heal_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .8 }); bbFx("gm_heal", feet(t), t, 1.05); sfx("heal1", .35); if (!GM_GAME && typeof gameNum === "function") gameNum(t, n || 50, { kind: "gain", resource: "hp" }); }
  else if (fam === 1) { bbFx("gm_mp", feet(t), t, 1.05); sfx("recovery", .35); if (!GM_GAME && typeof gameNum === "function") gameNum(t, n || 50, { kind: "gain", resource: "mp" }); }
  else if (fam === 2) { buffBeat(t); bbFx("gm_buff", feet(t), t, 1.1); }
  else { clip("045_cure_one_1", feet(t), { scale: tokenScaleAt(OY(t)) * .75 }); bbFx("gm_cure", center(t), t, .9); sfx("saint1", .3); }
  flashActor(t, ["#b8ffc8", "#b8dcff", "#ffe8a0", "#ffffff"][fam] || "#ffffff", 380).catch(() => {});
}
// little hearts (Made with Love): a drawn accent, not the effect
function gmHeart(c, x, y, r, rgb, a) { c.save(); c.translate(x, y); c.fillStyle = `rgba(${rgb},${a})`; c.beginPath(); c.moveTo(0, r * .35);
  c.bezierCurveTo(-r * 1.1, -r * .45, -r * .45, -r * 1.15, 0, -r * .45); c.bezierCurveTo(r * .45, -r * 1.15, r * 1.1, -r * .45, 0, r * .35); c.fill(); c.restore(); }
// the cloche: a drawn silver dome over a plate, lifts with C.clo.lift
function gmCloche(C, pt, s) {
  C.clo = Object.assign(GM_REC({}), { on: true, lift: 0, a: 0, shine: 0 });
  addP("hit", { x: pt.x, y: pt.y, life: 1e9, update: (p) => { if (!C.clo.on) p.dead = true; }, draw: (c, p) => { const K = C.clo; if (!K.on) { p.t = p.life; return; } if (K.a <= 0) return; const R = 70 * s;
    c.save(); c.globalAlpha = K.a; c.translate(p.x, p.y);
    c.beginPath(); c.ellipse(0, 0, R * 1.25, R * .3, 0, 0, Math.PI * 2); c.fillStyle = "#e9edf2"; c.fill(); c.strokeStyle = "#9aa3ad"; c.lineWidth = 2; c.stroke();   // plate
    c.translate(0, -K.lift); const g = c.createLinearGradient(-R, -R, R, 0); g.addColorStop(0, "#f7f9fb"); g.addColorStop(.45, "#c3cad3"); g.addColorStop(1, "#7d8793");
    c.beginPath(); c.moveTo(-R, -2); c.quadraticCurveTo(-R, -R * 1.15, 0, -R * 1.15); c.quadraticCurveTo(R, -R * 1.15, R, -2); c.closePath(); c.fillStyle = g; c.fill();
    c.fillStyle = "#aeb6c0"; c.fillRect(-R * 1.04, -4, R * 2.08, 6);
    c.beginPath(); c.arc(0, -R * 1.2, 7 * s, 0, Math.PI * 2); c.fillStyle = "#dfe4ea"; c.fill();                                                  // knob
    if (K.shine > 0) { c.globalCompositeOperation = "lighter"; glow(c, -R * .35 + K.shine * R * .7, -R * .7, R * .35, "255,255,255", .6 * Math.sin(K.shine * Math.PI)); }
    c.restore(); } });
}
// the strike's opening on the foe: step in, the weapon's own attack (a stand-in slash here), back home
async function gmStrikeHit(C, a, t, { knife = false } = {}) {
  await stepIn(a, t, 480, "dash");
  lean(a, 12 * a.baseFlip, 120).catch(() => {});
  sfx(knife ? "sword2" : "slash1", .45); bbFx("bb_slash", center(t), t, .95);
  if (knife) { await wait(60); bbFx("gm_glint", center(t), t, 1.1); sfx("flash2", .3); }
  markGate(); hitReact(t, knife ? "normal" : "light");
  if (knife && typeof gameNum === "function") gameNum(t, tv(C, "dmg"), { element: "physical" });
  await wait(knife ? 140 : 90);
}

const GM_TP = () => T("parts", "Particle density (%)", 100, 0, 250, 10);
const GM_TUNE = () => [TO("dish", "The dish", GM_DISHES.map((d) => d[0]), 0), T("fall", "Ingredient fall (ms)", 380, 200, 800, 10), T("gap", "Between ingredients (ms)", 150, 40, 400, 10),
  T("toss", "Pan toss (ms)", 520, 250, 1000, 10), T("dsize", "Dish size (%)", 75, 40, 160, 5), T("fly", "Dish flight (ms)", 520, 250, 1000, 10), T("bite", "Bite (ms)", 220, 100, 500, 10)];

def("g_serve", { changes: [{"id":"r1-bell","re":"remove Bell1 sfx, sounds too ominous; something cute like BattleCursor_2 (sounds like jelly)","text":"Bell1 is gone. The dish now lands on the pan with BattleCursor_2 (the jelly pop), and each ingredient lands with a softer one. Per your Made with Love note, Equip1 (pan clank) and Move1/Move2 (drops and the dish flight) are removed from every move, Serve included, since they are shared beats."}], who: "blanche", boss: "gm", foes: 1, name: "Cooking · Serve", icon: "i_cooking", tag: "Skill · you or one ally",
  intro: "The Gourmet pulls a skillet, the ingredients from the Kitchen drop in one by one, a toss in a puff of steam, and the dish lands on the pan. It flies to the ally, who eats it, and the effect plays.",
  rules: "The dish's effects apply at the ◆ beat (the bite). The cue follows the first effect's family: heal green, MP blue, buff gold, cure white.",
  tune: [...GM_TUNE(), TO("fam", "Effect family", GM_FAM, 0), T("num", "Amount shown", 50, 10, 99, 1), GM_TP()],
  beats: [
    { name: "Skillet", note: "the cook steps forward, the pan appears", run: async (C) => { const a = WA(); sfx("dash", .3); lean(a, -6 * a.baseFlip, 220).catch(() => {}); await gmSkillet(C, a); await wait(80); } },
    { name: "Ingredients", note: "one ingredient icon per taste drops in, each with a sizzle", run: async (C) => { await gmIngredients(C, WA(), gmDish(C)[2], tv(C, "gap")); } },
    { name: "Toss", note: "a flip in steam, the dish lands on the pan with a ding", run: async (C) => { C.d = await gmToss(C, WA(), gmDish(C)[1]); await wait(160); } },
    { name: "Serve", gate: true, note: "the dish flies to the ally, a bite, the effect", run: async (C) => { const a = WA(), t = gmAllies(1)[0];
      tween(200, EASE.sine, (u) => { C.pan.a = 1 - u; }).then(() => { C.pan.on = false; }).catch(() => {}); lean(a, 0, 200).catch(() => {});
      await gmFeed(C, C.d, t, tv(C, "fly")); markGate(); gmCueAll(C, t, tv(C, "num")); await wait(900); } },
  ] });

def("g_strike", { changes: [{"id":"r1-bell","re":"remove Bell1 sfx; use a cute sfx like BattleCursor_2","text":"Bell1 is gone; the dish lands with BattleCursor_2. Equip1 and Move1/Move2 removed here too (shared cooking beat)."}], who: "blanche", boss: "gm", foes: 1, name: "Cooking · Strike", icon: "i_cooking", tag: "Skill · free attack, no damage, the dish on each hit",
  intro: "A quicker toss, then the cook's normal attack: on the hit the dish bursts on the foe in a splat of sauce, no damage number, and the debuff lands.",
  rules: "In the game the attack itself is the weapon's own animation (a stand-in slash here). The splat rides each hit.",
  tune: [...GM_TUNE(), T("splat", "Splat size (%)", 100, 50, 180, 5), GM_TP()],
  beats: [
    { name: "Quick toss", note: "the pan, the ingredients, a short flip", run: async (C) => { const a = WA(); await gmSkillet(C, a); await gmIngredients(C, a, gmDish(C)[2], tv(C, "gap") * .7); C.d = await gmToss(C, a, gmDish(C)[1], .7); } },
    { name: "Attack", gate: true, note: "the weapon's attack; no damage", run: async (C) => { const a = WA(), t = gmFoe();
      tween(160, EASE.sine, (u) => { C.pan.a = 1 - u; }).then(() => { C.pan.on = false; }).catch(() => {});
      const d = C.d; tween(260, EASE.sine, (u) => { d.set({ x: lerp(d.x, OX(t), u * .2) }); }).catch(() => {});
      await gmStrikeHit(C, a, t); C.t = t; } },
    { name: "Splat", note: "the dish bursts on the foe, the debuff cue", run: async (C) => { const t = C.t, d = C.d, x0 = d.x, y0 = d.y, c0 = center(t);
      await tween(180, EASE.in, (u) => { d.set({ x: lerp(x0, c0.x, u), y: lerp(y0, c0.y, u), rot: u * 540 }); }); d.remove();
      sfx("water1", .45); sfx("blow3", .3); bbFx("gm_splat", { x: c0.x, y: OY(t) }, t, .85 * tv(C, "splat") / 100);
      clip("054_powerdown_1", feet(t), { scale: tokenScaleAt(OY(t)) * .8, opacity: .8 }); flashActor(t, "#c9a0ff", 360).catch(() => {}); await wait(420); } },
    { name: "Back", note: "back to place", run: async () => { await backHome(WA()); } },
  ] });

def("g_knife", { changes: [{"id":"r1-bell","re":"remove Bell1 sfx","text":"Bell1 is gone; the dish lands with BattleCursor_2, as in Strike."}], who: "blanche", boss: "gm", foes: 1, name: "Knife and Fork", icon: "i_knife", tag: "Strike · normal damage (HR 0) with 2 ingredients or fewer",
  intro: "Strike, with a cutlery glint crossing the slash, and the damage number as usual.",
  rules: "+0.3 s over Strike. The damage gate is the hit.",
  tune: [...GM_TUNE(), T("splat", "Splat size (%)", 100, 50, 180, 5), T("dmg", "Damage shown", 18, 1, 60, 1), GM_TP()],
  beats: [
    { name: "Quick toss", note: "as Strike", run: async (C) => { const a = WA(); await gmSkillet(C, a); await gmIngredients(C, a, gmDish(C)[2].slice(0, 2), tv(C, "gap") * .7); C.d = await gmToss(C, a, gmDish(C)[1], .7); } },
    { name: "Knife and fork", gate: true, note: "the slash with a cutlery glint, damage number", run: async (C) => { const a = WA(), t = gmFoe();
      tween(160, EASE.sine, (u) => { C.pan.a = 1 - u; }).then(() => { C.pan.on = false; }).catch(() => {});
      await gmStrikeHit(C, a, t, { knife: true }); C.t = t; } },
    { name: "Splat", note: "as Strike", run: async (C) => { const t = C.t, d = C.d, x0 = d.x, y0 = d.y, c0 = center(t);
      await tween(180, EASE.in, (u) => { d.set({ x: lerp(x0, c0.x, u), y: lerp(y0, c0.y, u), rot: u * 540 }); }); d.remove();
      sfx("water1", .45); bbFx("gm_splat", { x: c0.x, y: OY(t) }, t, .85 * tv(C, "splat") / 100); clip("054_powerdown_1", feet(t), { scale: tokenScaleAt(OY(t)) * .8, opacity: .8 }); await wait(420); } },
    { name: "Back", note: "back to place", run: async () => { await backHome(WA()); } },
  ] });

def("g_love", { changes: [{"id":"r1-sfx","re":"remove Bell1 and Equip1 and Move1-2 sfx","text":"All four removed, here and in every other move (they come from the shared cooking beats). The landing uses BattleCursor_2; Item1 still plays as each extra plate splits off."}], who: "blanche", boss: "gm", foes: 1, name: "Made with Love", icon: "i_love", tag: "Serve · one extra serving per 10 MP",
  intro: "The dish splits: hearts pop off it and each becomes a plate that flies to one more ally. Everyone eats together.",
  rules: "+0.4 s per extra ally. The effects apply on the bites (◆ at the first).",
  tune: [...GM_TUNE(), T("extra", "Extra servings", 2, 1, 2, 1), TO("fam", "Effect family", GM_FAM, 0), T("lgap", "Between plates (ms)", 140, 0, 400, 10), GM_TP()],
  beats: [
    { name: "Cook", note: "skillet, ingredients, toss (as Serve)", run: async (C) => { const a = WA(); await gmSkillet(C, a); await gmIngredients(C, a, gmDish(C)[2], tv(C, "gap")); C.d = await gmToss(C, a, gmDish(C)[1]); } },
    { name: "Split", note: "hearts pop off the dish, one plate per ally", run: async (C) => { const a = WA(), d = C.d, n = GM_GV ? Math.max(1, gmAllies(8).length) : 1 + tv(C, "extra"), s = a.s; C.L = gmAllies(n);
      tween(200, EASE.sine, (u) => { C.pan.a = 1 - u; }).then(() => { C.pan.on = false; }).catch(() => {});
      sfx("magic2", .3); sfx("up1", .25);
      for (let k = 0; k < nP(C, 12); k++) { const an = rnd(-Math.PI, 0), v = rnd(.8, 2); addP("hit", { x: d.x, y: d.y - d.h * .5, vx: Math.cos(an) * v, vy: Math.sin(an) * v, drag: .97, life: rnd(500, 800), draw: (c, p, u) => gmHeart(c, p.x, p.y, 9 * s * (1 - u * .3), GM_PINK, 1 - u) }); }
      C.plates = [d];
      for (let i = 1; i < n; i++) { const p = sprite(M.sprites[gmDish(C)[1]], $("factors"), { x: d.x, y: d.y, h: d.h * .8, z: 4410, opacity: 0 });
        const dx = (i % 2 ? -1 : 1) * 70 * s * Math.ceil(i / 2); tween(300, EASE.out, (u) => { p.set({ x: d.x + dx * u, y: d.y - 30 * s * Math.sin(u * Math.PI), opacity: u }); }).catch(() => {}); C.plates.push(p); sfx("item1", .25); await wait(120); }
      await wait(320); } },
    { name: "Everyone eats", gate: true, note: "each plate flies to its ally, bites together", run: async (C) => { lean(WA(), 0, 200).catch(() => {});
      const all = C.L.map((t, i) => (async () => { await wait(i * tv(C, "lgap")); const p = C.plates[i] || C.plates[0];
        addP("hit", { x: 0, y: 0, life: tv(C, "fly"), draw: (c, q, u) => { if (Math.random() < .5) gmHeart(c, p.x + rnd(-8, 8), p.y - p.h * .5 + rnd(-6, 6), 6 * WA().s, GM_PINK, .7 * (1 - u)); } });
        await gmFeed(C, p, t, tv(C, "fly")); if (i === 0) markGate(); gmCueAll(C, t); })());
      await Promise.all(all); await wait(900); } },
  ] });

def("g_ayce", { changes: [{"id":"r1-cutin","re":"remove the portrait cut-in (cut-ins are for Zero Power and Critical Success only); add Flower.ogg when all the food comes up","text":"The cut-in beat is gone; the move opens straight on the banquet. Flower.ogg plays as the four dishes rise (Bell2 removed from that beat as well, same toll family as Bell1)."}], who: "blanche", boss: "gm", foes: 1, name: "All You Can Eat", icon: "i_ayce", tag: "Heroic · a 4-ingredient banquet, once per scene",
  intro: "A banquet: four dishes rise over the party in a ring of gold light, and each flies to an eater. All targets eat together.",
  rules: "≈3.2 s. No cut-in: those are kept for Zero Powers and Critical Successes.",
  tune: [...GM_TUNE(), T("rise", "Banquet rise (ms)", 700, 300, 1400, 10), T("bx", "Banquet distance in front (px)", 170, 0, 400, 10), T("hold", "Banquet hold (ms)", 380, 0, 1000, 10), TO("fam", "Effect family", GM_FAM, 0), T("dim", "Scene dim (%)", 40, 0, 80, 5), GM_TP()],
  beats: [
    { name: "Banquet", note: "four dishes rise over the party in gold light", run: async (C) => { const a = WA(), s = a.s, L = gmAllies(3), keys = ["dish_greens", "dish_stew", "dish_pickle", "dish_crab"];
      // over the field in front of the party (the party stands in a column): centred on the column, a step towards the foes
      const P2 = [a, ...L], cx = P2.reduce((n, t) => n + OX(t), 0) / P2.length + face(a) * tv(C, "bx") * s, cy = P2.reduce((n, t) => n + OY(t) - hgt(t) * .55, 0) / P2.length;
      fdim(tv(C, "dim") / 100, 300, "#1a0e05").catch(() => {}); sfx("saint2", .4); sfx("flower", .55); bbFx("gm_sun", { x: cx, y: cy + 40 }, a, 1.6); ring({ x: cx, y: OY(a) }, { rgb: GM_GOLD, r0: 40, r1: 420, ms: 800, w: 6, s: 1 });
      C.plates = keys.map((k, i) => { const an = Math.PI + (i + .5) * Math.PI / keys.length, x = cx + Math.cos(an) * 90 * s, y = cy + Math.sin(an) * 190 * s;
        const p = sprite(M.sprites[k], $("factors"), { x, y: y + 60, h: 90 * s * tv(C, "dsize") / 100, z: 4410, opacity: 0 }); p.ty = y; return p; });
      await tween(tv(C, "rise"), EASE.out, (u) => { for (const p of C.plates) p.set({ y: p.ty + 60 * (1 - u), opacity: u, sx: .6 + .4 * u, sy: .6 + .4 * u }); });
      for (const p of C.plates) twinkles({ x: p.x, y: p.y - p.h * .5 }, { n: nP(C, 5), r: 40, rgb: GM_GOLD });
      sfx("item3", .3); await wait(tv(C, "hold")); } },
    { name: "Everyone eats", gate: true, note: "each plate to an eater, all together", run: async (C) => { const L = GM_GV ? gmAllies(4) : [WA(), ...gmAllies(3)];
      for (const p of C.plates.slice(L.length)) tween(300, EASE.sine, (u) => { p.set({ opacity: 1 - u }); }).then(() => p.remove()).catch(() => {});   // the game: fewer eaters than plates
      await Promise.all(L.map((t, i) => (async () => { await wait(i * 70); await gmFeed(C, C.plates[i], t, tv(C, "fly")); if (i === 0) markGate(); gmCueAll(C, t); })()));
      fdim(0, 500).catch(() => {}); await wait(900); } },
  ] });

def("g_spec", { changes: [{"id":"r1-chime","re":"remove Bell1; try Success_1 / success_3 / success_4","text":"Bell1 is gone. The reveal now plays Success_1 with success_3 layered under it; a new \"Reveal chime\" select switches the second layer to success_4 so you can compare."},{"id":"r2-bell3","re":"add Bell3 to the Specialty reveal","text":"Added. The reveal now rings Bell3 (the cheerful ding) with Success_1 under it, as the new default. The two Success mixes from round 2 stay on the Reveal chime select to compare."}], who: "blanche", boss: "gm", foes: 1, name: "Specialty of the House", icon: "i_spec", tag: "Heroic · the House Recipe, Light or Dark",
  intro: "A silver cloche appears before the cook. It lifts in a burst of the House's light (or darkness) and the signature dish is presented with a flourish, then it goes to its target.",
  rules: "≈3 s. The House type (Light or Dark) sets the burst. The House effects apply at ◆.",
  tune: [...GM_TUNE(), TO("type", "House type", ["Light", "Dark"], 0), TO("chime", "Reveal chime", ["Bell3 ding + Success 1", "Success 1 + Success 3", "Success 1 + Success 4"], 0), TO("on", "Served to", ["An ally (Restores 40 HP and 40 MP)", "An enemy (Deals 30 damage)"], 0), T("lift", "Cloche lift (ms)", 520, 250, 1000, 10), T("dim", "Scene dim (%)", 45, 0, 80, 5), GM_TP()],
  beats: [
    { name: "The cloche", note: "a plate and a silver dome appear before the cook, a glint runs across it", run: async (C) => { const a = WA(), P = gmPan(a), dark = tv(C, "type") === 1;
      fdim(tv(C, "dim") / 100, 300, dark ? "#0a0414" : "#141008").catch(() => {});
      C.cp = { x: P.x + face(a) * 20 * a.s, y: OY(a) - hgt(a) * .3 }; gmCloche(C, C.cp, a.s); sfx("equip2", .4);
      await tween(260, EASE.out, (u) => { C.clo.a = u; }); sfx("flash2", .25); await tween(420, EASE.sine, (u) => { C.clo.shine = u; }); await wait(120); } },
    { name: "Reveal", note: "the cloche lifts in a burst; the signature dish rises", run: async (C) => { const a = WA(), dark = tv(C, "type") === 1, s = a.s;
      if (dark) { sfx("darkness2", .45); pxfx("dark_eruption", { x: C.cp.x, y: C.cp.y + 10 }, hgt(a) * 1.2); }
      else { sfx("saint3", .45); bbFx("gm_sun", { x: C.cp.x, y: C.cp.y - 50 * s }, a, 1.2); bbFx("gm_bloom", { x: C.cp.x, y: C.cp.y }, a, .9); }
      flash(dark ? "#b090ff" : "#fff6dc", .4, 40, 320).catch(() => {}); shake(5, 300).catch(() => {});
      tween(tv(C, "lift"), EASE.outCubic, (u) => { C.clo.lift = 150 * s * u; C.clo.a = 1 - u * u; }).then(() => { C.clo.on = false; }).catch(() => {});
      const d = sprite(M.sprites.dish_house, $("factors"), { x: C.cp.x, y: C.cp.y, h: 100 * s * tv(C, "dsize") / 100, z: 4410, opacity: 0 }); C.d = d;
      await tween(tv(C, "lift"), EASE.out, (u) => { d.set({ y: C.cp.y - 30 * s * u, opacity: u, rot: (1 - u) * -20 }); });
      twinkles({ x: d.x, y: d.y - d.h * .5 }, { n: nP(C, 8), r: 60, rgb: dark ? "200,170,255" : GM_GOLD }); { const ch = tv(C, "chime"); if (ch === 0) { sfx("bell3", .5); sfx("success1", .35); } else { sfx("success1", .45); sfx(ch === 2 ? "success4" : "success3", .35); } }
      lean(a, 8 * a.baseFlip, 200).catch(() => {}); await wait(260); } },
    { name: "Served", gate: true, note: "the dish to its target, the House effect", run: async (C) => { const a = WA(), foe = tv(C, "on") === 1, t = foe ? gmFoe() : gmAllies(1)[0], dark = tv(C, "type") === 1;
      lean(a, 0, 200).catch(() => {});
      if (foe) { const d = C.d, x0 = d.x, y0 = d.y, c0 = center(t); await tween(300, EASE.in, (u) => { d.set({ x: lerp(x0, c0.x, u), y: lerp(y0, c0.y, u) - Math.sin(u * Math.PI) * 80, rot: u * 360 }); }); d.remove();
        markGate(); sfx(dark ? "darkness3" : "saint5", .45); bbFx(dark ? "gm_splat" : "gm_sun", { x: c0.x, y: dark ? OY(t) : c0.y }, t, .9); hitReact(t, "normal");
        if (typeof gameNum === "function") gameNum(t, 30, { element: dark ? "dark" : "light" }); }
      else { await gmFeed(C, C.d, t, tv(C, "fly")); markGate(); if (GM_GV) gmCueAll(C, t); else { gmCue(C, t, 0, 40); gmCue(C, t, 1, 40); } }
      fdim(0, 500).catch(() => {}); await wait(900); } },
  ] });
